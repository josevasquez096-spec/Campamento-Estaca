(() => {
  "use strict";
  const C = window.CAMPAMENTO_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NADA = /^(ninguna?s?|no|n\/?a|nada|no tengo|a nada|-|\.)$/i;
  const tiene = (v) => !!(v && String(v).trim() && !NADA.test(String(v).trim()));
  const CLAVE = "campamento-lider-sesion";

  let sesion = null;     // { access_token, refresh_token, expires_at, email }
  let yo = null;
  let datos = { jovenes: [], talleres: [] };

  // ---------------- Utilidades ----------------
  let toastT;
  function toast(msg, err = false) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (err ? " err" : "");
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast"), err ? 6000 : 3000);
  }
  function mostrar(id) {
    ["acceso", "panel", "cargando"].forEach((s) => ($("#" + s).hidden = s !== id));
    $("#who").hidden = id !== "panel";
  }
  const guardarSesion = () => { try { sesion ? localStorage.setItem(CLAVE, JSON.stringify(sesion)) : localStorage.removeItem(CLAVE); } catch { /* sin almacenamiento */ } };

  // ---------------- Auth (Supabase GoTrue) ----------------
  async function auth(path, body, method = "POST", token) {
    let r;
    try {
      r = await fetch(`${C.supabaseUrl}/auth/v1/${path}`, {
        method,
        headers: { apikey: C.supabaseKey, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw new Error("No hay conexión."); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = d.error_description || d.msg || d.message || d.error || "Error";
      if (/invalid login|invalid_grant|invalid credentials/i.test(m)) throw new Error("Clave incorrecta.");
      if (/rate limit|security purposes/i.test(m)) throw new Error("Demasiados intentos. Espera un minuto.");
      throw new Error(m);
    }
    return d;
  }
  function tomarSesion(d) {
    sesion = {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: Date.now() + (Number(d.expires_in) || 3600) * 1000,
      email: (d.user && d.user.email) || (sesion && sesion.email) || "",
    };
    guardarSesion();
  }
  async function token() {
    if (!sesion) throw new Error("Sesión cerrada.");
    if (Date.now() > sesion.expires_at - 60000) {
      try { tomarSesion(await auth("token?grant_type=refresh_token", { refresh_token: sesion.refresh_token })); }
      catch { salir(); throw new Error("Tu sesión expiró. Entra de nuevo."); }
    }
    return sesion.access_token;
  }
  async function rpc(fn, args) {
    const t = await token();
    let r;
    try {
      r = await fetch(`${C.supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: C.supabaseKey, Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
        body: JSON.stringify(args || {}),
      });
    } catch { throw new Error("No hay conexión."); }
    const d = await r.json().catch(() => null);
    if (r.status === 401) { salir(); throw new Error("Tu sesión expiró. Entra de nuevo."); }
    if (!r.ok) throw new Error((d && d.message) || "Algo salió mal.");
    return d;
  }
  async function salir() {
    const t = sesion && sesion.access_token;
    sesion = null; yo = null; datos = { jovenes: [], talleres: [] };
    guardarSesion();
    if (t) fetch(`${C.supabaseUrl}/auth/v1/logout`, { method: "POST", headers: { apikey: C.supabaseKey, Authorization: `Bearer ${t}` } }).catch(() => {});
    msg("");
    mostrar("acceso");
  }
  $("#btn-salir").addEventListener("click", salir);

  function msg(t, tipo = "") { const m = $("#auth-msg"); m.textContent = t; m.className = "auth-msg " + tipo; }

  async function enviando(form, fn) {
    const btn = $("button[type=submit]", form);
    const txt = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
    try { await fn(); } catch (e) { msg(e.message, "err"); } finally { btn.disabled = false; btn.innerHTML = txt; }
  }
  $("#f-entrar").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    enviando(f, async () => {
      tomarSesion(await auth("token?grant_type=password", { email: C.lideresCorreo, password: f.password.value }));
      f.password.value = "";
      await iniciar();
    });
  });
  // ---------------- Carga del panel ----------------
  async function iniciar() {
    mostrar("cargando");
    try {
      yo = await rpc("campamento_yo");
      if (!yo) { sesion = null; guardarSesion(); mostrar("acceso"); msg("Esta cuenta ya no tiene acceso al panel.", "err"); return; }
      await cargar();
      $("#scope").textContent = yo.barrio ? yo.barrio : "Toda la estaca";
      mostrar("panel");
    } catch (e) {
      if (sesion) { toast(e.message, true); mostrar("acceso"); } // si salir() ya cerró sesión, ya está en acceso
    }
  }
  async function cargar() {
    datos = await rpc("campamento_panel");
    $("#actualizado").textContent = `Actualizado: ${new Date().toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })}`;
    llenarFiltroBarrio();
    pintarTodo();
  }
  $("#btn-recargar").addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await cargar(); toast("Datos actualizados"); } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  });

  // ---------------- Derivados ----------------
  const estado = (j) => (j.confirmacion ? (j.confirmacion.asistira ? "si" : "no") : "sin");
  const nMed = (j) => (j.confirmacion ? (j.confirmacion.permiso_medico || []).length : 0);
  const nImg = (j) => (j.confirmacion ? (j.confirmacion.autorizacion_imagen || []).length : 0);
  const alergias = (j) => (j.confirmacion && j.confirmacion.alergias != null ? j.confirmacion.alergias : j.alergias);
  const medicamentos = (j) => (j.confirmacion && j.confirmacion.medicamentos != null ? j.confirmacion.medicamentos : j.medicamentos);
  const barrioDe = (j) => j.barrio || (j.barrio_original ? `Sin barrio (${j.barrio_original})` : "Sin barrio");
  const nombreTaller = (id) => { const t = datos.talleres.find((x) => x.id === id); return t ? t.nombre : ""; };
  const telLink = (t) => { const d = String(t || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `<a class="tel" href="tel:+1${d}">${esc(t)}</a>` : esc(t || "—"); };
  const tieneSalud = (j) => tiene(alergias(j)) || tiene(medicamentos(j)) || (j.confirmacion && (tiene(j.confirmacion.dieta_especial) || tiene(j.confirmacion.condiciones) || tiene(j.confirmacion.otras_necesidades)));

  function pintarTodo() { pintarResumen(); pintarLista(); pintarSalud(); pintarTalleres(); pintarDuplicados(); }

  // ---------------- Resumen ----------------
  function pintarResumen() {
    const J = datos.jovenes;
    const van = J.filter((j) => estado(j) === "si");
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const nNo = J.filter((j) => estado(j) === "no").length, nSin = J.filter((j) => estado(j) === "sin").length;
    const conMed = van.filter((j) => nMed(j)).length, conImg = van.filter((j) => nImg(j)).length;
    const k = [
      ["En la lista", J.length, `${J.filter((j) => j.fuente !== "web").length} del campamento pasado · ${J.filter((j) => j.fuente === "web").length} nuevos`, "var(--brand)"],
      ["Confirmados (van)", van.length, `${pct(van.length, J.length)}% de la lista`, "var(--ok)", pct(van.length, J.length)],
      ["No van", nNo, `${pct(nNo, J.length)}% de la lista`, "var(--bad)"],
      ["Sin responder", nSin, "del campamento pasado, aún no confirman", "var(--line-2)"],
      ["Permiso médico", `${conMed} / ${van.length}`, van.length - conMed ? `Faltan ${van.length - conMed} de los que van` : "Completo", conMed === van.length ? "var(--ok)" : "var(--warn)", pct(conMed, van.length)],
      ["Autorización de imagen", `${conImg} / ${van.length}`, van.length - conImg ? `Faltan ${van.length - conImg} de los que van` : "Completo", conImg === van.length ? "var(--ok)" : "var(--warn)", pct(conImg, van.length)],
      ["Toman medicamentos", van.filter((j) => tiene(medicamentos(j))).length, "de los que van · ver pestaña Salud", "var(--bad)"],
    ];
    $("#kpis").innerHTML = k.map(([t, n, s, c, m]) => `<div class="kpi" style="--c:${c}"><span>${t}</span><b>${n}</b>${s ? `<small>${s}</small>` : ""}${m != null ? `<div class="meter"><i style="width:${m}%"></i></div>` : ""}</div>`).join("");

    const grupos = {};
    J.forEach((j) => { const b = j.barrio || "Sin barrio"; (grupos[b] = grupos[b] || []).push(j); });
    const orden = [...C.barrios, "Sin barrio"].filter((b) => grupos[b]).concat(Object.keys(grupos).filter((b) => !C.barrios.includes(b) && b !== "Sin barrio"));
    const fila = (nombre, L, cls = "") => {
      const v = L.filter((j) => estado(j) === "si");
      const comp = v.filter((j) => nMed(j) && nImg(j)).length;
      const pct = L.length ? (v.length / L.length) * 100 : 0;
      return `<tr class="${cls}"><td>${esc(nombre)}</td><td class="n">${L.length}</td><td><span class="minibar"><i style="width:${pct}%"></i></span>${v.length}</td>
        <td class="n">${L.filter((j) => estado(j) === "no").length}</td><td class="n">${L.filter((j) => estado(j) === "sin").length}</td><td class="n">${comp} / ${v.length}</td></tr>`;
    };
    $("#tbl-barrios").innerHTML = `<thead><tr><th>Barrio</th><th class="n">En la lista</th><th>Van</th><th class="n">No van</th><th class="n">Sin responder</th><th class="n">Permisos completos</th></tr></thead>
      <tbody>${orden.map((b) => fila(b, grupos[b])).join("")}${orden.length > 1 ? fila("Total", J, "total") : ""}</tbody>`;
  }

  // ---------------- Lista de jóvenes ----------------
  function llenarFiltroBarrio() {
    const presentes = [...new Set(datos.jovenes.map((j) => j.barrio || "Sin barrio"))];
    const opts = [...C.barrios.filter((b) => presentes.includes(b)), ...presentes.filter((b) => !C.barrios.includes(b)).sort()];
    const sel = $("#f-barrio");
    const prev = sel.value;
    sel.innerHTML = `<option value="">Todos los barrios</option>` + opts.map((b) => `<option>${esc(b)}</option>`).join("");
    sel.value = opts.includes(prev) ? prev : "";
    sel.hidden = opts.length <= 1;
  }
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function filtrados() {
    const q = norm($("#q").value.trim());
    const qd = $("#q").value.replace(/\D/g, "");
    const b = $("#f-barrio").value, e = $("#f-estado").value, d = $("#f-docs").value;
    return datos.jovenes.filter((j) => {
      if (b && (j.barrio || "Sin barrio") !== b) return false;
      if (e && estado(j) !== e) return false;
      if (d === "faltan" && (estado(j) !== "si" || (nMed(j) && nImg(j)))) return false;
      if (d === "completos" && !(nMed(j) && nImg(j))) return false;
      if (q) {
        const texto = norm(`${j.nombres} ${j.apellidos} ${j.tutor || ""}`);
        const tels = `${j.telefono1 || ""} ${j.telefono2 || ""}`.replace(/\D/g, "");
        if (!texto.includes(q) && !(qd.length >= 4 && tels.includes(qd))) return false;
      }
      return true;
    });
  }
  ["#q", "#f-barrio", "#f-estado", "#f-docs"].forEach((s) => $(s).addEventListener("input", pintarLista));

  function chips(j) {
    const e = estado(j);
    const c = [`<span class="chip ${e}">${{ si: "Va", no: "No va", sin: "Sin responder" }[e]}</span>`];
    if (e === "si") {
      c.push(nMed(j) ? `<span class="chip ok">Permiso médico</span>` : `<span class="chip falta">Falta permiso médico</span>`);
      c.push(nImg(j) ? `<span class="chip ok">Aut. imagen</span>` : `<span class="chip falta">Falta aut. imagen</span>`);
    }
    if (tiene(medicamentos(j))) c.push(`<span class="chip med">Medicamentos</span>`);
    return c.join("");
  }
  const dl = (pares) => `<dl>${pares.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${k}</dt><dd>${v || "—"}</dd>`).join("")}</dl>`;
  function detalle(j) {
    const c = j.confirmacion || {};
    const archivos = (tipo, etiqueta) => (c[tipo] || []).map((p, i) => `<button type="button" data-ruta="${esc(p)}">${etiqueta}${(c[tipo] || []).length > 1 ? ` (${i + 1})` : ""} ↗</button>`).join("");
    const arch = archivos("permiso_medico", "Permiso médico") + archivos("autorizacion_imagen", "Autorización imagen");
    return `<div class="detalle">
      <div><h4>Datos</h4>${dl([
        ["Edad", j.edad ? esc(j.edad) + (j.confirmacion ? "" : " (en 2026)") : "—"], ["Género", esc(j.genero)], ["Barrio", esc(barrioDe(j))], ["Nacimiento", esc(j.fecha_nacimiento)],
        ["Celular", c.telefono_joven ? telLink(c.telefono_joven) : "—"], ["Correo", esc(c.correo)],
        ["Origen", j.fuente === "web" ? "Nuevo: se registró en esta página" : "Lista del campamento pasado (2026)"],
      ])}</div>
      <div><h4>Contacto</h4>${dl([
        ["Tutor", esc(j.tutor)], ["Tel. 1", telLink(j.telefono1)], ["Tel. 2", telLink(j.telefono2)],
        ["Emergencia", esc(c.contacto_emergencia)], ["Tel. emerg.", c.tel_emergencia ? telLink(c.tel_emergencia) : "—"],
      ])}</div>
      <div><h4>Salud</h4><div class="${tiene(medicamentos(j)) ? "med-box" : ""}">${dl([
        ["Alergias", esc(alergias(j))], ["Medicamentos", esc(medicamentos(j))],
        ["Se los toma solo/a", c.autoadministra == null ? "—" : c.autoadministra ? "Sí" : "<b>No — hablar con el tutor</b>"],
        ["Dieta", esc(c.dieta_especial)], ["Condiciones", esc(c.condiciones)], ["Otras", esc(c.otras_necesidades)],
      ])}</div></div>
      <div><h4>Campamento</h4>${dl([
        ["Asistencia", { si: "Va", no: `No va${c.motivo_no_asiste ? ` (${esc(c.motivo_no_asiste)})` : ""}`, sin: "Sin responder" }[estado(j)]],
        ["Taller 9:00", esc(nombreTaller(c.taller_bloque1))], ["Taller 10:00", esc(nombreTaller(c.taller_bloque2))],
        ["Normas", c.acepta_normas ? "Aceptadas" : "—"], ["Comentarios", esc(c.comentarios)],
        ["Respondió", c.actualizado ? esc(new Date(c.actualizado).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })) : "—"],
      ])}
      <h4 style="margin-top:16px">Permisos subidos</h4><p class="muted small" style="margin:0 0 6px">Verifica que tengan la firma del padre, madre o tutor.</p><div class="archivos">${arch || '<span class="muted small">Ninguno todavía</span>'}</div></div>
    </div>`;
  }
  function tarjeta(j, abierta = false) {
    const c = j.confirmacion || {};
    const t = [nombreTaller(c.taller_bloque1), nombreTaller(c.taller_bloque2)].filter(Boolean).join(" · ");
    return `<details class="joven"${abierta ? " open" : ""}><summary>
      <span class="nm">${esc(j.nombres)} ${esc(j.apellidos)}</span><span class="chips">${chips(j)}</span>
      <span class="sub"><span>${esc(barrioDe(j))}</span>${j.edad ? `<span>${esc(j.edad)} años${j.confirmacion ? "" : " (en 2026)"}</span>` : ""}${j.fuente === "web" ? `<span>Nuevo registro</span>` : ""}${t ? `<span>${esc(t)}</span>` : ""}</span>
    </summary>${detalle(j)}</details>`;
  }
  function pintarLista() {
    const L = filtrados();
    $("#conteo").textContent = `${L.length} de ${datos.jovenes.length} jóvenes`;
    $("#lista").innerHTML = L.length ? L.map((j) => tarjeta(j)).join("") : `<p class="vacio">No hay jóvenes con esos filtros.</p>`;
  }

  // ---------------- Salud ----------------
  const paraSalud = () => datos.jovenes.filter((j) => estado(j) !== "no" && tieneSalud(j));
  function pintarSalud() {
    const L = paraSalud();
    $("#salud").innerHTML = L.length ? L.map((j) => tarjeta(j, true)).join("") : `<p class="vacio">Nadie ha reportado alergias, medicamentos ni condiciones.</p>`;
  }

  // ---------------- Talleres ----------------
  function pintarTalleres() {
    const van = datos.jovenes.filter((j) => estado(j) === "si");
    $("#talleres").innerHTML = datos.talleres.map((t) => {
      const bloque = (b) => {
        const L = van.filter((j) => j.confirmacion[`taller_bloque${b}`] === t.id).sort((a, z) => a.nombres.localeCompare(z.nombres));
        const total = t[`bloque${b}`];
        return `<div class="bloque-row"><div class="row"><b>Bloque ${b} · ${b === 1 ? "9:00 a. m." : "10:00 a. m."}</b><span><strong>${total}</strong> / ${t.cupo} cupos${yo && yo.barrio ? ` · de tu barrio: ${L.length}` : ""}</span></div>
          <div class="bar${total >= t.cupo ? " lleno" : ""}"><i style="width:${Math.min(100, (total / t.cupo) * 100)}%"></i></div>
          ${L.length ? `<details><summary>Ver ${L.length} nombre${L.length > 1 ? "s" : ""}</summary><ol>${L.map((j) => `<li>${esc(j.nombres)} ${esc(j.apellidos)} <span class="small">· ${esc(j.barrio || "")}</span></li>`).join("")}</ol></details>` : ""}</div>`;
      };
      return `<div class="tcard"><h3>${esc(t.nombre)}</h3>${bloque(1)}${bloque(2)}</div>`;
    }).join("");
  }

  // ---------------- Archivos (enlaces firmados) ----------------
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ruta]");
    if (!b) return;
    const w = window.open("about:blank", "_blank");
    try {
      const t = await token();
      const r = await fetch(`${C.supabaseUrl}/storage/v1/object/sign/${C.bucket}/${b.dataset.ruta}`, {
        method: "POST",
        headers: { apikey: C.supabaseKey, Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 300 }),
      });
      const d = await r.json().catch(() => ({}));
      const url = d.signedURL || d.signedUrl;
      if (!r.ok || !url) throw new Error(d.message || "No se pudo abrir el archivo.");
      const full = `${C.supabaseUrl}/storage/v1${url.startsWith("/") ? "" : "/"}${url}`;
      if (w) w.location = full; else location.href = full;
    } catch (err) {
      if (w) w.close();
      toast(err.message, true);
    }
  });

  // ---------------- CSV ----------------
  function csv(nombre, cabeceras, filas) {
    const q = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const texto = "﻿" + [cabeceras, ...filas].map((f) => f.map(q).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
    a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const filaCompleta = (j) => {
    const c = j.confirmacion || {};
    return [j.nombres, j.apellidos, j.edad, j.genero, barrioDe(j), { si: "Va", no: "No va", sin: "Sin responder" }[estado(j)], c.motivo_no_asiste,
      nombreTaller(c.taller_bloque1), nombreTaller(c.taller_bloque2),
      nMed(j) ? "Sí" : "No", nImg(j) ? "Sí" : "No", alergias(j), medicamentos(j), c.autoadministra == null ? "" : c.autoadministra ? "Sí" : "No",
      c.dieta_especial, c.condiciones, c.otras_necesidades, j.tutor, j.telefono1, j.telefono2, c.telefono_joven, c.correo,
      c.contacto_emergencia, c.tel_emergencia, c.acepta_normas ? "Sí" : "", c.comentarios, c.actualizado ? new Date(c.actualizado).toLocaleString("es-DO") : ""];
  };
  const CAB = ["Nombres", "Apellidos", "Edad", "Género", "Barrio", "Asistencia", "Motivo no asiste", "Taller 9:00", "Taller 10:00", "Permiso médico", "Autorización imagen",
    "Alergias", "Medicamentos", "Se los toma solo", "Dieta", "Condiciones", "Otras necesidades", "Tutor", "Teléfono 1", "Teléfono 2", "Celular joven", "Correo",
    "Contacto emergencia", "Tel. emergencia", "Acepta normas", "Comentarios", "Respondió"];
  $("#btn-csv").addEventListener("click", () => csv("campamento-jovenes.csv", CAB, filtrados().map(filaCompleta)));
  $("#btn-csv-salud").addEventListener("click", () => csv("campamento-salud.csv", CAB, paraSalud().map(filaCompleta)));
  $("#btn-csv-talleres").addEventListener("click", () => {
    const filas = [];
    datos.talleres.forEach((t) => [1, 2].forEach((b) =>
      datos.jovenes.filter((j) => estado(j) === "si" && j.confirmacion[`taller_bloque${b}`] === t.id)
        .forEach((j) => filas.push([t.nombre, b === 1 ? "9:00" : "10:00", j.nombres, j.apellidos, j.barrio || "", j.edad]))));
    csv("campamento-talleres.csv", ["Taller", "Bloque", "Nombres", "Apellidos", "Barrio", "Edad"], filas);
  });

  // ---------------- Duplicados ----------------
  const fecha = (f) => (f ? new Date(f).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "—");
  function columnaDup(j) {
    const c = j.confirmacion || {};
    const etiqueta = j.fuente === "web" ? `Registro nuevo · ${esc(fecha(j.creado))}` : "Lista del campamento pasado (2026)";
    const tels = [j.telefono1, j.telefono2].filter(Boolean).map(telLink).join("<br>") || "—";
    const talleres = [nombreTaller(c.taller_bloque1), nombreTaller(c.taller_bloque2)].filter(Boolean).map(esc).join("<br>");
    return `<div class="dup-col"><p class="dup-tag">${etiqueta}</p><h3>${esc(j.nombres)} ${esc(j.apellidos)}</h3>${dl([
      ["Estado", `<span class="chips izq">${chips(j)}</span>`],
      ["Barrio", esc(barrioDe(j))], ["Edad", j.edad ? esc(j.edad) + (j.confirmacion ? "" : " (en 2026)") : "—"],
      ["Nacimiento", esc(j.fecha_nacimiento)], ["Tutor", esc(j.tutor)], ["Teléfonos", tels],
      ["Talleres", talleres], ["Permisos", `${nMed(j) ? "Médico ✓" : "Médico —"} · ${nImg(j) ? "Imagen ✓" : "Imagen —"}`],
      ["Respondió", c.actualizado ? esc(fecha(c.actualizado)) : "—"],
    ])}</div>`;
  }
  function pintarDuplicados() {
    const porId = new Map(datos.jovenes.map((j) => [j.id, j]));
    const pares = (datos.duplicados || []).map((d) => ({ ...d, a: porId.get(d.conservar), b: porId.get(d.quitar) })).filter((d) => d.a && d.b);
    $("#n-dup").textContent = pares.length ? pares.length : "";
    const aviso = $("#aviso-dup");
    aviso.hidden = !pares.length;
    aviso.innerHTML = `<b>${pares.length} posible${pares.length === 1 ? "" : "s"} registro${pares.length === 1 ? "" : "s"} duplicado${pares.length === 1 ? "" : "s"}.</b> Hay jóvenes que podrían estar dos veces en la lista. <span>Revisar</span>`;
    $("#duplicados").innerHTML = pares.length ? pares.map((d) => `
      <article class="dup${d.seguro ? " seguro" : ""}" data-a="${esc(d.conservar)}" data-b="${esc(d.quitar)}">
        <header class="dup-head"><b>${d.seguro ? "Muy probable" : "Revisar con cuidado"}</b>
          <span class="chips izq">${d.motivos.map((m) => `<span class="chip ${/teléfono|nacimiento/.test(m) ? "ok" : ""}">${esc(m)}</span>`).join("")}</span></header>
        <div class="dup-cols">${columnaDup(d.a)}${columnaDup(d.b)}</div>
        <footer class="dup-foot">
          <button type="button" class="btn btn-ghost sm" data-no>No son la misma persona</button>
          <button type="button" class="btn btn-glow sm" data-unir>Unir registros</button>
        </footer>
      </article>`).join("") : `<p class="vacio">No hay posibles duplicados. ✓</p>`;
    const F = datos.fusiones || [];
    $("#fusiones-wrap").hidden = !F.length;
    $("#fusiones").innerHTML = F.map((f) => `<div class="fusion"><div><b>${esc(f.quitado)}</b> se unió con <b>${esc(f.conservado)}</b>
      <span class="muted small">· ${esc(f.barrio || "Sin barrio")} · ${esc(fecha(f.hecho))}</span></div>
      <button type="button" class="btn btn-ghost sm" data-deshacer="${esc(f.id)}">Deshacer</button></div>`).join("");
  }
  async function accion(btn, fn, args, ok) {
    btn.disabled = true;
    try { await rpc(fn, args); await cargar(); toast(ok); } catch (e) { toast(e.message, true); btn.disabled = false; }
  }
  $("#duplicados").addEventListener("click", (e) => {
    const card = e.target.closest(".dup");
    if (!card) return;
    const nombre = (id) => { const j = datos.jovenes.find((x) => x.id === id); return j ? `${j.nombres} ${j.apellidos}` : ""; };
    const a = card.dataset.a, b = card.dataset.b;
    if (e.target.closest("[data-unir]")) {
      if (!confirm(`¿Unir los registros de "${nombre(b)}" y "${nombre(a)}"?\n\nQuedará un solo registro con los datos más recientes, la confirmación más reciente y todos los permisos de ambos. Se puede deshacer.`)) return;
      accion(e.target.closest("button"), "campamento_fusionar", { p_conservar: a, p_quitar: b }, "Registros unidos");
    } else if (e.target.closest("[data-no]")) {
      if (!confirm(`¿Confirmas que "${nombre(a)}" y "${nombre(b)}" son personas distintas? Este par no volverá a aparecer.`)) return;
      accion(e.target.closest("button"), "campamento_no_duplicado", { p_a: a, p_b: b }, "Marcados como personas distintas");
    }
  });
  $("#fusiones").addEventListener("click", (e) => {
    const b = e.target.closest("[data-deshacer]");
    if (!b || !confirm("¿Deshacer esta unión? Los dos registros vuelven a quedar separados, como estaban antes.")) return;
    accion(b, "campamento_deshacer_fusion", { p_id: Number(b.dataset.deshacer) }, "Unión deshecha");
  });

  // ---------------- Pestañas ----------------
  function irTab(nombre) {
    $$(".tabs [data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.tab === nombre)));
    $$(".tab").forEach((p) => (p.hidden = p.dataset.panel !== nombre));
  }
  $$(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => irTab(b.dataset.tab)));
  $("#aviso-dup").addEventListener("click", () => { irTab("duplicados"); window.scrollTo({ top: 0, behavior: "smooth" }); });

  // ---------------- Arranque ----------------
  try { sesion = JSON.parse(localStorage.getItem(CLAVE) || "null"); } catch { sesion = null; }
  if (sesion) iniciar();
  else mostrar("acceso");
})();

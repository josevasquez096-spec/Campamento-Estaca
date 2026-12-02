(() => {
  "use strict";
  const C = window.CAMPAMENTO_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NADA = /^(ninguna?s?|no|n\/?a|nada|no tengo|a nada|-|\.)$/i;
  const tiene = (v) => !!(v && String(v).trim() && !NADA.test(String(v).trim()));
  const AQUI = location.origin + location.pathname;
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
    ["acceso", "sin-acceso", "panel", "cargando"].forEach((s) => ($("#" + s).hidden = s !== id));
    $("#who").hidden = !(id === "panel" || id === "sin-acceso");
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
      if (/invalid login|invalid_grant|invalid credentials/i.test(m)) throw new Error("Correo o contraseña incorrectos.");
      if (/not confirmed/i.test(m)) throw new Error("Primero confirma tu correo con el enlace que te enviamos.");
      if (/already registered|already exists/i.test(m)) throw new Error("Ese correo ya tiene cuenta. Entra o usa “Olvidé mi contraseña”.");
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
    vista("entrar");
    mostrar("acceso");
  }
  $("#btn-salir").addEventListener("click", salir);
  $$("[data-salir]").forEach((b) => b.addEventListener("click", salir));

  function vista(v) {
    ["entrar", "crear", "olvido", "nueva"].forEach((k) => ($("#f-" + k).hidden = k !== v));
    msg("");
  }
  function msg(t, tipo = "") { const m = $("#auth-msg"); m.textContent = t; m.className = "auth-msg " + tipo; }
  $$("[data-vista]").forEach((b) => b.addEventListener("click", () => vista(b.dataset.vista)));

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
      tomarSesion(await auth("token?grant_type=password", { email: f.email.value.trim(), password: f.password.value }));
      f.password.value = "";
      await iniciar();
    });
  });
  $("#f-crear").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value.length < 8) return msg("La contraseña debe tener al menos 8 caracteres.", "err");
    enviando(f, async () => {
      const d = await auth(`signup?redirect_to=${encodeURIComponent(AQUI)}`, { email: f.email.value.trim(), password: f.password.value });
      f.password.value = "";
      if (d.access_token) { tomarSesion(d); await iniciar(); }
      else { vista("entrar"); msg("¡Listo! Revisa tu correo y toca el enlace para confirmarlo. Luego entra aquí.", "ok"); }
    });
  });
  $("#f-olvido").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    enviando(f, async () => {
      await auth(`recover?redirect_to=${encodeURIComponent(AQUI)}`, { email: f.email.value.trim() });
      vista("entrar");
      msg("Si el correo tiene cuenta, te llegará un enlace para crear una contraseña nueva.", "ok");
    });
  });
  $("#f-nueva").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value.length < 8) return msg("La contraseña debe tener al menos 8 caracteres.", "err");
    enviando(f, async () => {
      await auth("user", { password: f.password.value }, "PUT", await token());
      f.password.value = "";
      toast("Contraseña guardada ✅");
      await iniciar();
    });
  });

  // ---------------- Carga del panel ----------------
  async function iniciar() {
    mostrar("cargando");
    try {
      yo = await rpc("campamento_yo");
      $("#who-name").textContent = sesion.email;
      if (!yo) { $("#sa-correo").textContent = sesion.email; mostrar("sin-acceso"); return; }
      await cargar();
      $("#scope").textContent = yo.barrio ? yo.barrio : "Toda la estaca";
      $("#tab-lideres").hidden = !yo.admin;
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
  const nombreTaller = (id) => { const t = datos.talleres.find((x) => x.id === id); return t ? `${t.emoji} ${t.nombre}` : ""; };
  const telLink = (t) => { const d = String(t || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `<a class="tel" href="tel:+1${d}">${esc(t)}</a>` : esc(t || "—"); };
  const tieneSalud = (j) => tiene(alergias(j)) || tiene(medicamentos(j)) || (j.confirmacion && (tiene(j.confirmacion.dieta_especial) || tiene(j.confirmacion.condiciones) || tiene(j.confirmacion.otras_necesidades)));

  function pintarTodo() { pintarResumen(); pintarLista(); pintarSalud(); pintarTalleres(); }

  // ---------------- Resumen ----------------
  function pintarResumen() {
    const J = datos.jovenes;
    const van = J.filter((j) => estado(j) === "si");
    const k = [
      ["Inscritos", J.length, "", "var(--cyan)"],
      ["Van ✅", van.length, J.length ? `${Math.round((van.length / J.length) * 100)}% del total` : "", "var(--lime)"],
      ["No van ❌", J.filter((j) => estado(j) === "no").length, "", "var(--pink)"],
      ["Sin responder ⏳", J.filter((j) => estado(j) === "sin").length, "", "var(--muted)"],
      ["Permiso médico", van.filter((j) => nMed(j)).length, `de ${van.length} que van`, "var(--yellow)"],
      ["Autorización imagen", van.filter((j) => nImg(j)).length, `de ${van.length} que van`, "var(--orange)"],
      ["Toman medicamentos 💊", van.filter((j) => tiene(medicamentos(j))).length, "de los que van", "var(--red-soft)"],
    ];
    $("#kpis").innerHTML = k.map(([t, n, s, c]) => `<div class="kpi" style="--c:${c}"><span>${t}</span><b>${n}</b>${s ? `<small>${s}</small>` : ""}</div>`).join("");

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
    $("#tbl-barrios").innerHTML = `<thead><tr><th>Barrio</th><th>Inscritos</th><th>Van</th><th>No van</th><th>Sin resp.</th><th>Permisos completos</th></tr></thead>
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
    const c = [`<span class="chip ${e}">${{ si: "✅ Va", no: "❌ No va", sin: "⏳ Sin responder" }[e]}</span>`];
    if (e === "si") {
      c.push(nMed(j) ? `<span class="chip ok">🩺 Médico</span>` : `<span class="chip falta">🩺 Falta médico</span>`);
      c.push(nImg(j) ? `<span class="chip ok">📸 Imagen</span>` : `<span class="chip falta">📸 Falta imagen</span>`);
    }
    if (tiene(medicamentos(j))) c.push(`<span class="chip med">💊</span>`);
    return c.join("");
  }
  const dl = (pares) => `<dl>${pares.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${k}</dt><dd>${v || "—"}</dd>`).join("")}</dl>`;
  function detalle(j) {
    const c = j.confirmacion || {};
    const archivos = (tipo, etiqueta) => (c[tipo] || []).map((p, i) => `<button type="button" data-ruta="${esc(p)}">${etiqueta} ${i + 1} ↗</button>`).join("");
    const arch = archivos("permiso_medico", "🩺 Médico") + archivos("autorizacion_imagen", "📸 Imagen");
    return `<div class="detalle">
      <div><h4>Datos</h4>${dl([
        ["Edad", esc(j.edad)], ["Género", esc(j.genero)], ["Barrio", esc(barrioDe(j))], ["Nacimiento", esc(j.fecha_nacimiento)],
        ["Celular", c.telefono_joven ? telLink(c.telefono_joven) : "—"], ["Correo", esc(c.correo)],
        ["Origen", j.fuente === "web" ? "Se registró en la página" : "Formulario de inscripción"],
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
        ["Asistencia", { si: "✅ Va", no: `❌ No va${c.motivo_no_asiste ? ` (${esc(c.motivo_no_asiste)})` : ""}`, sin: "⏳ Sin responder" }[estado(j)]],
        ["Taller 9:00", esc(nombreTaller(c.taller_bloque1))], ["Taller 10:00", esc(nombreTaller(c.taller_bloque2))],
        ["Normas", c.acepta_normas ? "Aceptadas" : "—"], ["Comentarios", esc(c.comentarios)],
        ["Respondió", c.actualizado ? esc(new Date(c.actualizado).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })) : "—"],
      ])}
      <h4 style="margin-top:10px">Permisos subidos</h4><div class="archivos">${arch || '<span class="muted small">Ninguno todavía</span>'}</div></div>
    </div>`;
  }
  function tarjeta(j, abierta = false) {
    const c = j.confirmacion || {};
    const t = [nombreTaller(c.taller_bloque1), nombreTaller(c.taller_bloque2)].filter(Boolean).join(" · ");
    return `<details class="joven"${abierta ? " open" : ""}><summary>
      <span class="nm">${esc(j.nombres)} ${esc(j.apellidos)}</span><span class="chips">${chips(j)}</span>
      <span class="sub"><span>${esc(barrioDe(j))}</span>${j.edad ? `<span>${esc(j.edad)} años</span>` : ""}${t ? `<span>${esc(t)}</span>` : ""}</span>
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
        return `<div class="bloque-row"><b>Bloque ${b} · ${b === 1 ? "9:00" : "10:00"} — ${total} / ${t.cupo}${yo && yo.barrio ? ` (de tu barrio: ${L.length})` : ""}</b>
          <div class="bar"><i style="width:${Math.min(100, (total / t.cupo) * 100)}%"></i></div>
          ${L.length ? `<details><summary>Ver ${L.length} nombre${L.length > 1 ? "s" : ""}</summary><ol>${L.map((j) => `<li>${esc(j.nombres)} ${esc(j.apellidos)} <span class="small">· ${esc(j.barrio || "")}</span></li>`).join("")}</ol></details>` : ""}</div>`;
      };
      return `<div class="tcard"><h3>${esc(t.emoji)} ${esc(t.nombre)}</h3>${bloque(1)}${bloque(2)}</div>`;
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
      nombreTaller(c.taller_bloque1).replace(/^\S+\s/, ""), nombreTaller(c.taller_bloque2).replace(/^\S+\s/, ""),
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

  // ---------------- Pestañas ----------------
  $$(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => {
    $$(".tabs [data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    $$(".tab").forEach((p) => (p.hidden = p.dataset.panel !== b.dataset.tab));
    if (b.dataset.tab === "lideres") cargarLideres();
  }));

  // ---------------- Gestión de líderes ----------------
  let unidades = [];
  function pintarLideres(r) {
    unidades = r.unidades || [];
    const sel = $("#sel-unidad");
    const prev = sel.value;
    sel.innerHTML = `<option value="">Toda la estaca</option>` + unidades.filter((u) => u.id !== "estaca").map((u) => `<option value="${esc(u.id)}">Solo ${esc(u.nombre)}</option>`).join("");
    sel.value = prev;
    const nombreU = (id) => (!id || id === "estaca" ? "Toda la estaca" : (unidades.find((u) => u.id === id) || {}).nombre || id);
    $("#lista-lideres").innerHTML = r.lideres.map((l) => `<div class="lider-row">
      <div class="info"><b>${esc(l.nombre || l.correo)}</b><span class="muted small">${esc(l.correo)} · ${esc(nombreU(l.unidad_id))}</span></div>
      <div class="chips">${l.admin ? `<span class="chip ok">Admin</span>` : ""}${l.tiene_cuenta ? `<span class="chip si">Cuenta activa</span>` : `<span class="chip sin">Aún sin cuenta</span>`}
        ${l.correo !== yo.correo ? `<button class="btn btn-ghost sm" data-editar="${esc(l.correo)}">Editar</button><button class="btn btn-ghost sm" data-quitar="${esc(l.correo)}">Quitar</button>` : `<span class="chip">Tú</span>`}</div>
    </div>`).join("");
    $$("[data-quitar]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`¿Quitar el acceso de ${b.dataset.quitar}?`)) return;
      try { pintarLideres(await rpc("campamento_lideres_admin", { p_accion: "quitar", p_correo: b.dataset.quitar })); toast("Acceso quitado"); }
      catch (e) { toast(e.message, true); }
    }));
    $$("[data-editar]").forEach((b) => b.addEventListener("click", () => {
      const l = r.lideres.find((x) => x.correo === b.dataset.editar);
      const f = $("#f-lider");
      f.correo.value = l.correo; f.nombre.value = l.nombre || ""; f.unidad.value = l.unidad_id && l.unidad_id !== "estaca" ? l.unidad_id : ""; f.admin.checked = l.admin;
      f.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
  }
  async function cargarLideres() {
    try { pintarLideres(await rpc("campamento_lideres_admin", { p_accion: "listar" })); } catch (e) { toast(e.message, true); }
  }
  $("#f-lider").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.correo.value.trim())) return toast("Escribe un correo válido.", true);
    try {
      pintarLideres(await rpc("campamento_lideres_admin", { p_accion: "agregar", p_correo: f.correo.value, p_nombre: f.nombre.value, p_unidad: f.unidad.value || null, p_admin: f.admin.checked }));
      toast("Líder guardado ✅");
      f.reset();
    } catch (err) { toast(err.message, true); }
  });

  // ---------------- Arranque ----------------
  (async () => {
    // Regreso desde un enlace de correo (confirmación o recuperación)
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get("error_description")) {
      history.replaceState(null, "", AQUI);
      mostrar("acceso"); vista("entrar");
      return msg(h.get("error_description").replace(/\+/g, " "), "err");
    }
    if (h.get("access_token")) {
      tomarSesion({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: h.get("expires_in") });
      history.replaceState(null, "", AQUI);
      try { const u = await auth("user", null, "GET", sesion.access_token); sesion.email = u.email; guardarSesion(); } catch { /* seguimos */ }
      if (h.get("type") === "recovery") { mostrar("acceso"); return vista("nueva"); }
      return iniciar();
    }
    try { sesion = JSON.parse(localStorage.getItem(CLAVE) || "null"); } catch { sesion = null; }
    if (sesion) return iniciar();
    vista("entrar");
    mostrar("acceso");
  })();
})();

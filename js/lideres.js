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
  let datos = { jovenes: [], adultos: [], todos: [], talleres: [] };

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

  // Error de red (sin señal): lo marcado se guarda en el teléfono y se reintenta.
  const sinRed = () => Object.assign(new Error("No hay conexión."), { red: true });

  // ---------------- Auth (Supabase GoTrue) ----------------
  async function auth(path, body, method = "POST", token) {
    let r;
    try {
      r = await fetch(`${C.supabaseUrl}/auth/v1/${path}`, {
        method,
        headers: { apikey: C.supabaseKey, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw sinRed(); }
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
      catch (e) { if (e.red) throw e; salir(); throw new Error("Tu sesión expiró. Entra de nuevo."); }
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
    } catch { throw sinRed(); }
    const d = await r.json().catch(() => null);
    if (r.status === 401) { salir(); throw new Error("Tu sesión expiró. Entra de nuevo."); }
    if (!r.ok) throw new Error((d && d.message) || "Algo salió mal.");
    return d;
  }
  async function salir() {
    const t = sesion && sesion.access_token;
    sesion = null; yo = null; datos = { jovenes: [], adultos: [], todos: [], talleres: [] };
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
      let t = ""; try { t = sessionStorage.getItem("campamento-tab") || ""; } catch { /* */ }
      if (t && $(`.tabs [data-tab="${t}"]`)) irTab(t);
      sincronizar();
    } catch (e) {
      if (sesion) { toast(e.message, true); mostrar("acceso"); } // si salir() ya cerró sesión, ya está en acceso
    }
  }
  // Inscripciones de jóvenes abiertas/cerradas (el formulario público las respeta).
  function pintarInsc(abiertas) {
    const el = $("#insc");
    el.hidden = false;
    el.className = "insc " + (abiertas ? "abiertas" : "cerradas");
    el.innerHTML = abiertas
      ? `<span><b>Inscripciones de jóvenes: abiertas.</b> Los jóvenes pueden confirmar y registrarse en la página.</span><button type="button" class="btn btn-ghost sm" data-insc="false">Cerrar inscripciones</button>`
      : `<span><b>Inscripciones de jóvenes: cerradas.</b> La página ya no deja confirmar ni registrarse. Desde este panel sí puedes confirmar, añadir y subir permisos.</span><button type="button" class="btn btn-ghost sm" data-insc="true">Reabrir</button>`;
  }
  $("#insc").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-insc]");
    if (!b) return;
    const abrir = b.dataset.insc === "true";
    if (!confirm(abrir ? "¿Reabrir las inscripciones? Los jóvenes podrán volver a confirmar y registrarse en la página." : "¿Cerrar las inscripciones? Los jóvenes ya no podrán confirmar ni registrarse en la página.")) return;
    b.disabled = true;
    try { pintarInsc(await rpc("campamento_set_inscripciones", { p_abiertas: abrir })); toast(abrir ? "Inscripciones abiertas" : "Inscripciones cerradas"); }
    catch (err) { toast(err.message, true); b.disabled = false; }
  });
  async function cargar() {
    rpc("campamento_inscripciones_abiertas").then(pintarInsc).catch(() => {});
    const d = await rpc("campamento_panel");
    const todos = aplicarCola(d.jovenes || []);
    datos = { ...d, todos, borrados: d.borrados || [], jovenes: todos.filter((j) => j.tipo !== "adulto"), adultos: todos.filter((j) => j.tipo === "adulto") };
    $("#actualizado").textContent = `Actualizado: ${new Date().toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })}`;
    llenarFiltroBarrio();
    llenarBarriosPase();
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
  const origen = (j) => ({ web: "Nuevo: se registró en esta página", lider: "Añadido por un líder el día del campamento", manual: "Inscrito por un líder (después del cierre del formulario)" }[j.fuente] || "Lista del campamento pasado (2026)");
  const tieneSalud = (j) => tiene(alergias(j)) || tiene(medicamentos(j)) || (j.confirmacion && (tiene(j.confirmacion.dieta_especial) || tiene(j.confirmacion.condiciones) || tiene(j.confirmacion.otras_necesidades)));

  function pintarTodo() { pintarResumen(); pintarPase(); pintarLista(); pintarSalud(); pintarTalleres(); pintarAdultos(); pintarDuplicados(); pintarBorrados(); }

  // ---------------- Resumen ----------------
  // Inscritos = confirmaron que van. Potenciales = de la lista del campamento pasado (17 años o menos) que aún no responden.
  const potencial = (j) => estado(j) === "sin" && (j.tipo === "adulto" || !(Number(j.edad) > 17));
  function pintarResumen() {
    const J = datos.jovenes;
    const van = J.filter((j) => estado(j) === "si"), pot = J.filter(potencial);
    const total = van.length + pot.length;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const conMed = van.filter((j) => nMed(j)).length, conImg = van.filter((j) => nImg(j)).length;
    const nuevos = van.filter((j) => j.fuente !== "excel").length;
    const A = datos.adultos, aVan = A.filter((j) => estado(j) === "si").length, aPot = A.filter(potencial).length;
    const k = [
      ["Jóvenes inscritos", van.length, `Confirmaron que van · ${van.length - nuevos} del campamento pasado, ${nuevos} nuevos`, "var(--ok)", pct(van.length, total)],
      ["Potenciales inscritos", pot.length, `Del campamento pasado (17 años o menos), aún no confirman · Potencial total: ${total}`, "var(--line-2)"],
      ["Adultos y líderes inscritos", aVan, `Potenciales: ${aPot} sin responder · Potencial total: ${aVan + aPot}`, "var(--brand-2)"],
      ["Permiso médico", `${conMed} / ${van.length}`, van.length - conMed ? `Faltan ${van.length - conMed} de los inscritos` : "Completo", conMed === van.length ? "var(--ok)" : "var(--warn)", pct(conMed, van.length)],
      ["Autorización de imagen", `${conImg} / ${van.length}`, van.length - conImg ? `Faltan ${van.length - conImg} de los inscritos` : "Completo", conImg === van.length ? "var(--ok)" : "var(--warn)", pct(conImg, van.length)],
      ["Toman medicamentos", van.filter((j) => tiene(medicamentos(j))).length, "de los inscritos · ver pestaña Salud", "var(--bad)"],
    ];
    $("#kpis").innerHTML = k.map(([t, n, s, c, m]) => `<div class="kpi" style="--c:${c}"><span>${t}</span><b>${n}</b>${s ? `<small>${s}</small>` : ""}${m != null ? `<div class="meter"><i style="width:${m}%"></i></div>` : ""}</div>`).join("");

    const grupos = {};
    J.filter((j) => estado(j) === "si" || potencial(j)).forEach((j) => { const b = j.barrio || "Sin barrio"; (grupos[b] = grupos[b] || []).push(j); });
    const orden = [...C.barrios, "Sin barrio"].filter((b) => grupos[b]).concat(Object.keys(grupos).filter((b) => !C.barrios.includes(b) && b !== "Sin barrio"));
    const conLlegada = datos.todos.some((j) => j.llegada === "si");
    const fila = (nombre, L, cls = "") => {
      const v = L.filter((j) => estado(j) === "si"), p = L.filter(potencial).length;
      const comp = v.filter((j) => nMed(j) && nImg(j)).length;
      const pct = v.length + p ? (v.length / (v.length + p)) * 100 : 0;
      return `<tr class="${cls}"><td>${esc(nombre)}</td><td><span class="minibar"><i style="width:${pct}%"></i></span>${v.length}</td>
        <td class="n">${p}</td><td class="n">${v.length + p}</td><td class="n">${comp} / ${v.length}</td>${conLlegada ? `<td class="n">${L.filter((j) => j.llegada === "si").length}</td>` : ""}</tr>`;
    };
    $("#tbl-barrios").innerHTML = `<thead><tr><th>Barrio</th><th>Inscritos</th><th class="n">Potenciales</th><th class="n">Potencial total</th><th class="n">Permisos completos</th>${conLlegada ? `<th class="n">Llegaron</th>` : ""}</tr></thead>
      <tbody>${orden.map((b) => fila(b, grupos[b])).join("")}${orden.length > 1 ? fila("Total", J.filter((j) => estado(j) === "si" || potencial(j)), "total") : ""}</tbody>`;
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
      if (e === "sin" ? !potencial(j) : e && estado(j) !== e) return false;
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
    const c = [`<span class="chip ${e}">${{ si: "Inscrito · va", no: "No va", sin: "Potencial · sin confirmar" }[e]}</span>`];
    if (llegada(j) === "si") c.push(`<span class="chip ok">Llegó</span>`);
    if (j.tipo === "adulto") {
      c.push(`<span class="chip nuevo">${esc(j.rol || "Adulto")}</span>`);
      if (tiene(medicamentos(j))) c.push(`<span class="chip med">Medicamentos</span>`);
      return c.join("");
    }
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
    const archivos = (tipo, etiqueta) => (c[tipo] || []).map((p, i) => `<span class="archivo"><button type="button" data-ruta="${esc(p)}">${etiqueta}${(c[tipo] || []).length > 1 ? ` (${i + 1})` : ""} ↗</button><button type="button" class="quitar" data-quitar="${esc(p)}" data-id="${esc(j.id)}" title="Quitar este archivo" aria-label="Quitar ${etiqueta}">✕</button></span>`).join("");
    const arch = archivos("permiso_medico", "Permiso médico") + archivos("autorizacion_imagen", "Autorización imagen");
    const subir = (tipo, etiqueta) => `<label class="btn btn-ghost sm subir">+ ${etiqueta}<input type="file" accept="image/*,application/pdf" multiple data-subir="${tipo}" data-id="${esc(j.id)}"></label>`;
    return `<div class="detalle">
      <div><h4>Datos</h4>${dl([
        ["Edad", j.edad ? esc(j.edad) + (j.confirmacion ? "" : " (en 2026)") : "—"], ["Género", esc(j.genero)], ["Barrio", esc(barrioDe(j))], ["Nacimiento", esc(j.fecha_nacimiento)],
        ["Celular", c.telefono_joven ? telLink(c.telefono_joven) : "—"], ["Correo", esc(c.correo)],
        ["Origen", origen(j)],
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
        ["Respondió", c.actualizado ? esc(new Date(c.actualizado).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })) + (c.actualizado_por === "lider" ? " · lo registró un líder" : "") : "—"],
      ])}
      <h4 style="margin-top:16px">Permisos subidos</h4><p class="muted small" style="margin:0 0 6px">Verifica que tengan la firma del padre, madre o tutor.</p><div class="archivos">${arch || '<span class="muted small">Ninguno todavía</span>'}</div>
      ${j.confirmacion ? `<div class="subir-fila">${subir("permiso_medico", "Subir permiso médico")}${subir("autorizacion_imagen", "Subir autorización de imagen")}</div>`
        : `<p class="muted small" style="margin:8px 0 0">Para subir permisos, primero confirma su asistencia.</p>`}
      <div class="acciones"><button type="button" class="btn btn-glow sm" data-editar="${esc(j.id)}">${j.confirmacion ? "Editar datos" : "Confirmar asistencia"}</button><button type="button" class="btn btn-danger sm" data-borrar="${esc(j.id)}">Borrar registro</button><button type="button" class="btn btn-ghost sm" data-tipo="adulto" data-id="${esc(j.id)}">Pasar a adultos</button></div></div>
    </div>`;
  }
  function tarjeta(j, abierta = false) {
    const c = j.confirmacion || {};
    const t = j.tipo === "adulto" ? (c.dias && c.dias.length ? `Días: ${c.dias.join(", ")}` : "") : [nombreTaller(c.taller_bloque1), nombreTaller(c.taller_bloque2)].filter(Boolean).join(" · ");
    return `<details class="joven"${abierta ? " open" : ""}><summary>
      <span class="nm">${esc(j.nombres)} ${esc(j.apellidos)}</span><span class="chips">${chips(j)}</span>
      <span class="sub"><span>${esc(barrioDe(j))}</span>${j.edad ? `<span>${esc(j.edad)} años${j.confirmacion ? "" : " (en 2026)"}</span>` : ""}${j.fuente === "web" ? `<span>Nuevo registro</span>` : j.fuente === "lider" ? `<span>Añadido en el campamento</span>` : j.fuente === "manual" ? `<span>Inscrito por un líder</span>` : ""}${t ? `<span>${esc(t)}</span>` : ""}</span>
    </summary>${j.tipo === "adulto" ? detalleAdulto(j) : detalle(j)}</details>`;
  }
  function pintarLista() {
    const L = filtrados();
    $("#conteo").textContent = `${L.length} ${{ si: L.length === 1 ? "inscrito" : "inscritos", sin: L.length === 1 ? "potencial (aún no confirma)" : "potenciales (aún no confirman)", no: "dijeron que no van", "": "en total en la base de datos" }[$("#f-estado").value]}`;
    $("#lista").innerHTML = L.length ? L.map((j) => tarjeta(j)).join("") : `<p class="vacio">No hay jóvenes con esos filtros.</p>`;
  }

  // ---------------- Adultos ----------------
  function detalleAdulto(j) {
    const c = j.confirmacion || {};
    const lista = (x) => (x && x.length ? x.map(esc).join(", ") : "—");
    return `<div class="detalle">
      <div><h4>Datos</h4>${dl([
        ["Rol", esc(j.rol) || '<span class="muted">Sin indicar (se inscribió con el formulario de jóvenes)</span>'],
        ["Edad", esc(j.edad)], ["Género", esc(j.genero)], ["Barrio", esc(barrioDe(j))],
        ["Teléfono", telLink(j.telefono1)], ["Otro tel.", j.telefono2 ? telLink(j.telefono2) : "—"], ["Correo", esc(c.correo)],
        ["Origen", origen(j)],
      ])}</div>
      <div><h4>Participación</h4>${dl([
        ["Asistencia", { si: "Va", no: `No va${c.motivo_no_asiste ? ` (${esc(c.motivo_no_asiste)})` : ""}`, sin: "Sin responder" }[estado(j)]],
        ["Días", lista(c.dias)], ["Puede ayudar en", lista(c.ayuda)],
        ["Normas", c.acepta_normas ? "Aceptadas" : "—"], ["Comentarios", esc(c.comentarios)],
        ["Respondió", c.actualizado ? esc(fecha(c.actualizado)) : "—"],
      ])}</div>
      <div><h4>Salud</h4><div class="${tiene(medicamentos(j)) ? "med-box" : ""}">${dl([
        ["Alergias", esc(alergias(j))], ["Medicamentos", esc(medicamentos(j))], ["Dieta", esc(c.dieta_especial)], ["Condiciones", esc(c.condiciones)],
      ])}</div></div>
      <div><h4>Emergencia</h4>${dl([["Contacto", esc(c.contacto_emergencia)], ["Teléfono", c.tel_emergencia ? telLink(c.tel_emergencia) : "—"]])}
        <div class="acciones"><button type="button" class="btn btn-glow sm" data-editar="${esc(j.id)}">${j.confirmacion ? "Editar datos" : "Confirmar asistencia"}</button><button type="button" class="btn btn-danger sm" data-borrar="${esc(j.id)}">Borrar registro</button><button type="button" class="btn btn-ghost sm" data-tipo="joven" data-id="${esc(j.id)}">Pasar a jóvenes</button></div></div>
    </div>`;
  }
  function adultosFiltrados() {
    const q = norm($("#qa").value.trim()), qd = $("#qa").value.replace(/\D/g, "");
    const b = $("#fa-barrio").value, e = $("#fa-estado").value;
    return datos.adultos.filter((j) => {
      if (b && (j.barrio || "Sin barrio") !== b) return false;
      if (e === "sin" ? !potencial(j) : e && estado(j) !== e) return false;
      if (q && !norm(`${j.nombres} ${j.apellidos}`).includes(q) && !(qd.length >= 4 && `${j.telefono1 || ""} ${j.telefono2 || ""}`.replace(/\D/g, "").includes(qd))) return false;
      return true;
    });
  }
  function pintarListaAdultos() {
    const L = adultosFiltrados();
    $("#conteo-adultos").textContent = `${L.length} ${{ si: L.length === 1 ? "inscrito" : "inscritos", sin: L.length === 1 ? "potencial (sin responder)" : "potenciales (sin responder)", no: "dijeron que no van", "": "en total en la base de datos" }[$("#fa-estado").value]}`;
    $("#lista-adultos").innerHTML = L.length ? L.map((j) => tarjeta(j)).join("") : `<p class="vacio">No hay adultos con esos filtros.</p>`;
  }
  function pintarAdultos() {
    const A = datos.adultos, van = A.filter((j) => estado(j) === "si");
    const pot = A.filter(potencial).length;
    $("#n-adultos").textContent = van.length || "";
    const k = [
      ["Adultos inscritos", van.length, `Confirmaron que van · ${van.filter((j) => j.rol).length} con el formulario de adultos`, "var(--ok)"],
      ["Potencial restante", pot, "De la lista del campamento pasado, aún sin responder (se pueden confirmar)", "var(--line-2)"],
      ["Potencial total", van.length + pot, "Inscritos + potencial restante", "var(--brand-2)"],
    ];
    $("#kpis-adultos").innerHTML = k.map(([t, n, s, c]) => `<div class="kpi" style="--c:${c}"><span>${t}</span><b>${n}</b>${s ? `<small>${s}</small>` : ""}</div>`).join("");
    const cuenta = (arr) => { const m = {}; arr.forEach((x) => (m[x] = (m[x] || 0) + 1)); return Object.entries(m).sort((a, z) => z[1] - a[1]); };
    const roles = cuenta(van.map((j) => j.rol || "Sin indicar"));
    const ayuda = cuenta(van.flatMap((j) => (j.confirmacion && j.confirmacion.ayuda) || []));
    const dias = ["Lunes 4", "Martes 5", "Miércoles 6"].map((d) => [d, van.filter((j) => j.confirmacion && (j.confirmacion.dias || []).includes(d)).length]);
    const fila = (pares) => pares.length ? pares.map(([n, c]) => `<span class="pill-n"><b>${c}</b> ${esc(n)}</span>`).join("") : '<span class="muted small">—</span>';
    $("#roles-adultos").innerHTML = `<h2>De los que van</h2>
      <div class="resumen-filas"><div><h4>Por rol</h4>${fila(roles)}</div><div><h4>Por día</h4>${fila(dias)}</div><div><h4>Pueden ayudar en</h4>${fila(ayuda)}</div></div>`;
    const presentes = [...new Set(A.map((j) => j.barrio || "Sin barrio"))];
    const sel = $("#fa-barrio"), prev = sel.value;
    const opts = [...C.barrios.filter((b) => presentes.includes(b)), ...presentes.filter((b) => !C.barrios.includes(b)).sort()];
    sel.innerHTML = `<option value="">Todos los barrios</option>` + opts.map((b) => `<option>${esc(b)}</option>`).join("");
    sel.value = opts.includes(prev) ? prev : "";
    pintarListaAdultos();
  }
  ["#qa", "#fa-barrio", "#fa-estado"].forEach((x) => $(x).addEventListener("input", pintarListaAdultos));
  $("#btn-csv-adultos").addEventListener("click", () => csv("campamento-adultos.csv",
    ["Nombres", "Apellidos", "Rol", "Edad", "Género", "Barrio", "Asistencia", "Motivo no asiste", "Días", "Puede ayudar en", "Teléfono", "Otro teléfono", "Correo",
      "Alergias", "Medicamentos", "Dieta", "Condiciones", "Contacto emergencia", "Tel. emergencia", "Acepta normas", "Comentarios", "Respondió"],
    adultosFiltrados().map((j) => { const c = j.confirmacion || {}; return [j.nombres, j.apellidos, j.rol, j.edad, j.genero, barrioDe(j),
      { si: "Va", no: "No va", sin: "Sin responder" }[estado(j)], c.motivo_no_asiste, (c.dias || []).join(", "), (c.ayuda || []).join(", "),
      j.telefono1, j.telefono2, c.correo, alergias(j), medicamentos(j), c.dieta_especial, c.condiciones, c.contacto_emergencia, c.tel_emergencia,
      c.acepta_normas ? "Sí" : "", c.comentarios, c.actualizado ? new Date(c.actualizado).toLocaleString("es-DO") : ""]; })));
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-tipo]");
    if (!b) return;
    const j = datos.todos.find((x) => x.id === b.dataset.id);
    const destino = b.dataset.tipo === "adulto" ? "adultos" : "jóvenes";
    if (!j || !confirm(`¿Pasar a ${j.nombres} ${j.apellidos} a ${destino}?`)) return;
    b.disabled = true;
    try { await rpc("campamento_cambiar_tipo", { p_id: j.id, p_tipo: b.dataset.tipo }); await cargar(); toast(`Ahora está en ${destino}`); }
    catch (err) { toast(err.message, true); b.disabled = false; }
  });

  // ---------------- Borrar registros ----------------
  function pintarBorrados() {
    [["#borrados-jovenes", (j) => j.tipo !== "adulto"], ["#borrados-adultos", (j) => j.tipo === "adulto"]].forEach(([sel, f]) => {
      const L = datos.borrados.filter(f), el = $(sel), abierto = el.open;
      el.hidden = !L.length;
      el.innerHTML = `<summary>Borrados (${L.length}) <span class="muted small">· se pueden restaurar</span></summary>` + L.map((j) =>
        `<div class="fusion"><div><b>${esc(j.nombres)} ${esc(j.apellidos)}</b> <span class="muted small">· ${esc(barrioDe(j))} · borrado ${esc(fecha(j.borrado))}</span></div>
          <div class="acciones-fila"><button type="button" class="btn btn-ghost sm" data-restaurar="${esc(j.id)}">Restaurar</button>
          <button type="button" class="btn btn-danger sm" data-definitivo="${esc(j.id)}">Borrar para siempre</button></div></div>`).join("");
      el.open = abierto;
    });
  }
  async function borrarArchivos(j) {
    const c = j.confirmacion || {};
    const rutas = [...(c.permiso_medico || []), ...(c.autorizacion_imagen || [])];
    if (!rutas.length) return true;
    try {
      const r = await fetch(`${C.supabaseUrl}/storage/v1/object/${C.bucket}`, {
        method: "DELETE",
        headers: { apikey: C.supabaseKey, Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: rutas }),
      });
      return r.ok;
    } catch { return false; }
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-borrar], [data-restaurar], [data-definitivo]");
    if (!b) return;
    const id = b.dataset.borrar || b.dataset.restaurar || b.dataset.definitivo;
    const j = [...datos.todos, ...datos.borrados].find((x) => x.id === id);
    if (!j) return;
    const n = `${j.nombres} ${j.apellidos}`;
    if (b.dataset.borrar && !confirm(`¿Borrar el registro de ${n}?\n\nDeja de contar en el panel y el joven ya no podrá buscarse. Queda en "Borrados" y se puede restaurar.`)) return;
    if (b.dataset.definitivo) {
      const ok = prompt(`Vas a borrar PARA SIEMPRE a ${n}, con su confirmación y sus permisos subidos. No se puede deshacer.\n\nEscribe BORRAR para confirmar:`);
      if (ok === null) return;
      if (ok.trim().toUpperCase() !== "BORRAR") { toast("No se borró: no escribiste BORRAR.", true); return; }
    }
    b.disabled = true;
    try {
      if (b.dataset.borrar) await rpc("campamento_borrar", { p_id: id });
      if (b.dataset.restaurar) await rpc("campamento_borrar", { p_id: id, p_restaurar: true });
      let aviso = "";
      if (b.dataset.definitivo) {
        if (!(await borrarArchivos(j))) aviso = " (no se pudieron borrar sus archivos)";
        await rpc("campamento_borrar_definitivo", { p_id: id });
      }
      await cargar();
      toast(b.dataset.borrar ? `${n} pasó a Borrados` : b.dataset.restaurar ? `${n} fue restaurado` : `${n} fue borrado para siempre${aviso}`, !!aviso);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  });

  // ---------------- Salud ----------------
  const paraSalud = () => [...datos.jovenes, ...datos.adultos].filter((j) => estado(j) !== "no" && tieneSalud(j));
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

  // ---------------- Exportar a Excel ----------------
  // Se exporta como Excel (.xlsx) de verdad: un CSV con comas sale todo en una columna en el
  // Excel de PC configurado en español (allí espera punto y coma). El .xlsx abre bien en Excel,
  // Google Sheets, Numbers y en el celular, con acentos, teléfonos como texto y encabezado fijo.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(archivos) { // sin compresión ("stored"): suficiente y sin dependencias
    const enc = new TextEncoder(), partes = [], central = [];
    const d = new Date(), hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let pos = 0;
    for (const [nombre, texto] of archivos) {
      const n = enc.encode(nombre), datos = enc.encode(texto), crc = crc32(datos);
      const cab = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, hora, 2], [12, fecha, 2], [14, crc, 4], [18, datos.length, 4], [22, datos.length, 4], [26, n.length, 2], [28, 0, 2]]
        .forEach(([o, v, t]) => (t === 4 ? cab.setUint32(o, v, true) : cab.setUint16(o, v, true)));
      const cen = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, hora, 2], [14, fecha, 2], [16, crc, 4], [20, datos.length, 4], [24, datos.length, 4], [28, n.length, 2], [42, pos, 4]]
        .forEach(([o, v, t]) => (t === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true)));
      partes.push(cab, n, datos); central.push(cen, n);
      pos += 30 + n.length + datos.length;
    }
    const tam = central.reduce((a, x) => a + x.byteLength, 0);
    const fin = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [8, archivos.length, 2], [10, archivos.length, 2], [12, tam, 4], [16, pos, 4]]
      .forEach(([o, v, t]) => (t === 4 ? fin.setUint32(o, v, true) : fin.setUint16(o, v, true)));
    return new Blob([...partes, ...central, fin], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  function excel(nombre, cabeceras, filas) {
    const x = (v) => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const col = (i) => { let s = ""; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
    const todas = [cabeceras, ...filas];
    const celda = (v, r, c, cab) => {
      const ref = col(c) + (r + 1);
      if (v === null || v === undefined || v === "") return "";
      if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${cab ? ' s="1"' : ""}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    };
    const anchos = cabeceras.map((_, c) => Math.min(50, Math.max(8, ...todas.map((f) => String(f[c] ?? "").length + 2))));
    const hoja = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${todas.map((f, r) => `<row r="${r + 1}">${f.map((v, c) => celda(v, r, c, r === 0)).join("")}</row>`).join("")}</sheetData></worksheet>`;
    const titulo = x(nombre.replace(/\.\w+$/, "").replace(/[\[\]:*?/\\]/g, " ").slice(0, 31) || "Hoja1");
    const blob = zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${titulo}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ["xl/worksheets/sheet1.xml", hoja],
    ]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nombre.replace(/\.csv$/, "") + ".xlsx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const csv = excel;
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
    const etiqueta = j.fuente === "web" ? `Registro nuevo · ${esc(fecha(j.creado))}` : j.fuente === "lider" ? `Añadido por un líder · ${esc(fecha(j.creado))}` : j.fuente === "manual" ? `Inscrito por un líder · ${esc(fecha(j.creado))}` : "Lista del campamento pasado (2026)";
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
    const porId = new Map(datos.todos.map((j) => [j.id, j]));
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
    const nombre = (id) => { const j = datos.todos.find((x) => x.id === id); return j ? `${j.nombres} ${j.apellidos}` : ""; };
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

  // ---------------- Pasar lista (día del campamento) ----------------
  // Lo marcado se aplica al instante en pantalla y se guarda en el teléfono (cola) hasta que
  // el servidor lo recibe: si no hay señal, se reintenta solo.
  const COLA = "campamento-lista-cola";
  let cola = { marcas: {}, nuevos: [] };
  try { cola = { marcas: {}, nuevos: [], ...JSON.parse(localStorage.getItem(COLA) || "{}") }; } catch { /* */ }
  const guardarCola = () => { try { localStorage.setItem(COLA, JSON.stringify(cola)); } catch { /* */ } };
  const pendientes = () => Object.keys(cola.marcas).length + cola.nuevos.length;
  const llegada = (j) => j.llegada || "";
  let verPase = "todos", sincronizando = false, ultimoError = "";

  function registroLocal(n) {
    const d = n.datos, edad = Number(d.edad) || null;
    const t = d.tel_tutor || d.telefono || null;
    return {
      id: n.id, nombres: d.nombres, apellidos: d.apellidos, edad, genero: d.genero || null, barrio: d.barrio || null,
      tutor: d.tutor || null, telefono1: t, telefono2: d.tel_tutor && d.telefono ? d.telefono : null,
      alergias: d.alergias || null, medicamentos: d.medicamentos || null, fuente: "lider", creado: n.ts,
      tipo: edad >= 18 ? "adulto" : "joven", llegada: "si", llegada_hora: n.ts, _local: true,
      confirmacion: { asistira: true, alergias: d.alergias || null, medicamentos: d.medicamentos || null,
        contacto_emergencia: d.tutor || null, tel_emergencia: d.tel_tutor || null, permiso_medico: [], autorizacion_imagen: [] },
    };
  }
  function aplicarCola(lista) {
    const ids = new Set(lista.map((j) => j.id));
    cola.nuevos.filter((n) => !ids.has(n.id)).forEach((n) => lista.push(registroLocal(n)));
    lista.forEach((j) => {
      const m = cola.marcas[j.id];
      if (m) { j.llegada = m.estado || null; j.llegada_hora = m.estado ? m.ts : null; }
    });
    return lista;
  }
  function repartir() {
    datos.jovenes = datos.todos.filter((j) => j.tipo !== "adulto");
    datos.adultos = datos.todos.filter((j) => j.tipo === "adulto");
  }

  async function sincronizar() {
    if (sincronizando || !sesion || !pendientes()) { pintarSync(); return; }
    sincronizando = true; pintarSync();
    try {
      for (const n of [...cola.nuevos]) {
        try {
          const r = await rpc("campamento_agregar_rapido", { p_id: n.id, p_datos: n.datos });
          const j = datos.todos.find((x) => x.id === n.id);
          if (j) { j._local = false; if (r && r.tipo) j.tipo = r.tipo; }
        } catch (e) {
          if (e.red || !sesion) throw e;
          toast(`No se pudo añadir a ${n.datos.nombres} ${n.datos.apellidos}: ${e.message}`, true);
          datos.todos = datos.todos.filter((x) => x.id !== n.id);
        }
        cola.nuevos = cola.nuevos.filter((x) => x.id !== n.id);
        guardarCola();
      }
      repartir();
      const enviadas = Object.entries(cola.marcas);
      if (enviadas.length) {
        await rpc("campamento_pasar_lista", { p_marcas: enviadas.map(([id, m]) => ({ id, estado: m.estado || "", ts: m.ts })) });
        enviadas.forEach(([id, m]) => { if (cola.marcas[id] && cola.marcas[id].ts === m.ts) delete cola.marcas[id]; });
        guardarCola();
      }
      ultimoError = "";
    } catch (e) {
      ultimoError = e.red ? "red" : e.message;
    } finally {
      sincronizando = false;
      pintarPase();
    }
  }
  setInterval(() => { if (pendientes()) sincronizar(); }, 15000);
  window.addEventListener("online", () => sincronizar());

  function pintarSync() {
    const n = pendientes(), el = $("#l-sync"), badge = $("#n-cola");
    badge.hidden = !n; badge.textContent = n;
    if (!el) return;
    if (!n) { el.className = "sync ok"; el.textContent = "Todo guardado"; return; }
    el.className = "sync warn";
    el.textContent = sincronizando ? `Guardando ${n} cambio${n > 1 ? "s" : ""}…`
      : ultimoError === "red" ? `Sin señal: ${n} cambio${n > 1 ? "s" : ""} guardado${n > 1 ? "s" : ""} en este teléfono. Se enviarán solos cuando vuelva la conexión. No cierres la página.`
      : ultimoError ? `${n} cambio${n > 1 ? "s" : ""} sin enviar (${ultimoError}). Se reintentará solo.`
      : `${n} cambio${n > 1 ? "s" : ""} por enviar…`;
  }

  function llenarBarriosPase() {
    const presentes = [...new Set(datos.todos.map((j) => j.barrio || "Sin barrio"))];
    const opts = [...C.barrios.filter((b) => presentes.includes(b)), ...presentes.filter((b) => !C.barrios.includes(b)).sort()];
    const sel = $("#l-barrio");
    const prev = sel.value || (() => { try { return localStorage.getItem("campamento-lista-barrio") || ""; } catch { return ""; } })();
    sel.innerHTML = `<option value="">Todos los barrios</option>` + opts.map((b) => `<option>${esc(b)}</option>`).join("");
    sel.value = opts.includes(prev) ? prev : "";
    const rb = $("#r-barrio"), rprev = rb.value;
    rb.innerHTML = `<option value="">—</option>` + [...C.barrios, "Estaca", "Otro"].map((b) => `<option>${esc(b)}</option>`).join("");
    rb.value = rprev;
  }
  const nombreDe = (j) => `${j.nombres || ""} ${j.apellidos || ""}`.trim();
  const hora = (t) => (t ? new Date(t).toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" }) : "");

  function base() {
    const b = $("#l-barrio").value, tipo = $("#l-tipo").value;
    return datos.todos.filter((j) => (tipo === "todos" || (tipo === "adulto") === (j.tipo === "adulto")) && (!b || (j.barrio || "Sin barrio") === b));
  }
  function delPase() {
    const q = norm($("#l-q").value.trim());
    const soloVan = $("#l-quien").value === "van";
    return base()
      .filter((j) => (q ? norm(nombreDe(j) + " " + (j.tutor || "")).includes(q) : !soloVan || estado(j) === "si" || llegada(j)))
      .sort((a, b) => norm(nombreDe(a)).localeCompare(norm(nombreDe(b))));
  }
  function pintarPase() {
    pintarSync();
    if (!$("#l-filas")) return;
    const L = delPase();
    const n = { si: 0, no: 0, "": 0 };
    L.forEach((j) => n[llegada(j)]++);
    const tot = L.length || 1;
    $("#l-prog").innerHTML = [["todos", "Todos", L.length], ["", "Pendientes", n[""]], ["si", "Llegaron", n.si], ["no", "No vinieron", n.no]]
      .map(([v, t, c]) => `<button type="button" class="p-${v || "pend"}" data-ver="${v}" aria-pressed="${verPase === v}"><b>${c}</b>${t}</button>`).join("");
    $("#l-bar").innerHTML = `<i class="b-si" style="width:${(n.si / tot) * 100}%"></i><i class="b-no" style="width:${(n.no / tot) * 100}%"></i>`;
    const V = verPase === "todos" ? L : L.filter((j) => llegada(j) === verPase);
    const todos = !$("#l-barrio").value;
    $("#l-filas").innerHTML = V.length ? V.map((j) => {
      const e = llegada(j), med = tiene(medicamentos(j)), ale = tiene(alergias(j));
      const sub = [
        todos ? esc(j.barrio || "Sin barrio") : "",
        j.edad ? `${esc(j.edad)} años` : "",
        j.tipo === "adulto" && $("#l-tipo").value === "todos" ? "Adulto" : "",
        estado(j) === "si" ? "" : estado(j) === "no" ? "Dijo que no iba" : "No confirmó",
        e === "si" && j.llegada_hora ? `Llegó ${hora(j.llegada_hora)}` : "",
        j._local ? "Sin enviar" : j.fuente === "lider" ? "Añadido hoy" : "",
      ].filter(Boolean).map((x) => `<span>${x}</span>`).join("");
      return `<div class="pf ${e ? "m-" + e : ""}" data-id="${esc(j.id)}">
        <div class="pf-info">
          <span class="nm">${esc(nombreDe(j))}</span>
          <span class="sub">${sub}</span>
          ${med || ale ? `<span class="pf-salud">${med ? `<span class="chip med">Medicamentos</span>` : ""}${ale ? `<span class="chip falta">Alergias</span>` : ""}</span>` : ""}
        </div>
        <div class="pf-btns">
          <button type="button" class="mk si" data-marca="si" aria-pressed="${e === "si"}" aria-label="Llegó: ${esc(nombreDe(j))}">✓</button>
          <button type="button" class="mk no" data-marca="no" aria-pressed="${e === "no"}" aria-label="No vino: ${esc(nombreDe(j))}">✗</button>
        </div>
      </div>`;
    }).join("") : `<div class="vacio">${$("#l-q").value.trim() ? "Nadie con ese nombre. Si no está en la lista, añádelo con el botón de arriba." : "No hay nadie en esta vista."}</div>`;
  }

  function marcar(id, estadoNuevo) {
    const j = datos.todos.find((x) => x.id === id);
    if (!j) return;
    const ts = new Date().toISOString();
    j.llegada = estadoNuevo || null; j.llegada_hora = estadoNuevo ? ts : null;
    cola.marcas[id] = { estado: estadoNuevo, ts };
    guardarCola();
    pintarPase();
    sincronizar();
  }
  $("#l-filas").addEventListener("click", (e) => {
    const b = e.target.closest("[data-marca]");
    if (!b) return;
    const fila = b.closest("[data-id]"), j = datos.todos.find((x) => x.id === fila.dataset.id);
    if (j) marcar(j.id, llegada(j) === b.dataset.marca ? "" : b.dataset.marca);
  });
  $("#l-prog").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ver]");
    if (b) { verPase = b.dataset.ver; pintarPase(); }
  });
  ["#l-tipo", "#l-quien"].forEach((s) => $(s).addEventListener("change", pintarPase));
  $("#l-barrio").addEventListener("change", (e) => {
    try { localStorage.setItem("campamento-lista-barrio", e.target.value); } catch { /* */ }
    pintarPase();
  });
  $("#l-q").addEventListener("input", pintarPase);
  $("#btn-csv-lista").addEventListener("click", () => {
    const b = $("#l-barrio").value;
    csv(`asistencia${b ? "-" + b.toLowerCase().replace(/\s+/g, "-") : ""}.csv`,
      ["Nombres", "Apellidos", "Tipo", "Edad", "Barrio", "Asistencia", "Hora de llegada", "Confirmó", "Tutor", "Teléfono", "Medicamentos", "Alergias"],
      delPase().map((j) => [j.nombres, j.apellidos, j.tipo === "adulto" ? "Adulto" : "Joven", j.edad, j.barrio || "", { si: "Llegó", no: "No vino", "": "Pendiente" }[llegada(j)],
        llegada(j) === "si" ? hora(j.llegada_hora) : "", { si: "Va", no: "No va", sin: "Sin responder" }[estado(j)], j.tutor || "", j.telefono1 || "",
        tiene(medicamentos(j)) ? medicamentos(j) : "", tiene(alergias(j)) ? alergias(j) : ""]));
  });

  // Actualiza sola cada 30 s mientras la lista está abierta (por si otro líder marca en su teléfono).
  setInterval(async () => {
    if (!sesion || $("#panel").hidden || document.hidden || $('.tab[data-panel="lista"]').hidden) return;
    try { await sincronizar(); await cargar(); } catch { /* sin señal: se reintenta luego */ }
  }, 30000);

  // ---- Añadir en el momento ----
  const fr = $("#f-rapido");
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  function abrirRapido(abrir = true) {
    fr.hidden = !abrir; $("#btn-rapido").hidden = abrir;
    $("#r-msg").textContent = "";
    if (abrir) {
      if (!fr.barrio.value) fr.barrio.value = $("#l-barrio").value && [...fr.barrio.options].some((o) => o.value === $("#l-barrio").value) ? $("#l-barrio").value : "";
      fr.nombres.focus();
    }
  }
  $("#btn-rapido").addEventListener("click", () => abrirRapido(true));
  $("#btn-rapido-cerrar").addEventListener("click", () => { fr.reset(); $("#r-parecidos").hidden = true; abrirRapido(false); });

  // Mientras escribe el nombre, muestra si ya está en la lista (para no duplicarlo).
  function parecidos() {
    const t = norm(`${fr.nombres.value} ${fr.apellidos.value}`).split(/\s+/).filter((x) => x.length >= 3);
    const box = $("#r-parecidos");
    if (!t.length) { box.hidden = true; return; }
    const m = datos.todos.filter((j) => { const n = norm(nombreDe(j)); return t.every((x) => n.includes(x)); }).slice(0, 4);
    box.hidden = !m.length;
    box.innerHTML = m.length ? `<p><b>¿Ya está en la lista?</b> Si es una de estas personas, márcala en vez de añadirla de nuevo:</p>` + m.map((j) =>
      `<div class="par"><span><b>${esc(nombreDe(j))}</b> <span class="muted">· ${esc(j.barrio || "Sin barrio")}${j.edad ? ` · ${esc(j.edad)} años` : ""}${llegada(j) === "si" ? " · ya llegó" : ""}</span></span>
        ${llegada(j) === "si" ? "" : `<button type="button" class="btn btn-ghost sm" data-ya="${esc(j.id)}">Marcar que llegó</button>`}</div>`).join("") : "";
  }
  fr.nombres.addEventListener("input", parecidos);
  fr.apellidos.addEventListener("input", parecidos);
  $("#r-parecidos").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ya]");
    if (!b) return;
    const j = datos.todos.find((x) => x.id === b.dataset.ya);
    marcar(b.dataset.ya, "si");
    toast(`${j ? nombreDe(j) : "Marcado"}: llegó`);
    fr.reset(); $("#r-parecidos").hidden = true; abrirRapido(false);
  });

  fr.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = (k) => fr[k].value.trim();
    const dig = (k) => v(k).replace(/\D/g, "");
    const err = (m, k) => { $("#r-msg").textContent = m; if (k) fr[k].focus(); };
    if (!v("nombres")) return err("Escribe el nombre.", "nombres");
    if (!v("apellidos")) return err("Escribe el apellido.", "apellidos");
    if (v("telefono") && dig("telefono").length !== 10) return err("El teléfono del joven debe tener 10 dígitos.", "telefono");
    if (v("tel_tutor") && dig("tel_tutor").length !== 10) return err("El teléfono del tutor debe tener 10 dígitos.", "tel_tutor");
    const datosN = {};
    ["nombres", "apellidos", "edad", "genero", "barrio", "telefono", "tutor", "tel_tutor", "alergias", "medicamentos"].forEach((k) => { if (v(k)) datosN[k] = v(k); });
    const n = { id: uuid(), datos: { ...datosN, ts: new Date().toISOString() }, ts: new Date().toISOString() };
    cola.nuevos.push(n);
    guardarCola();
    const j = registroLocal(n);
    datos.todos.push(j); repartir();
    llenarFiltroBarrio(); llenarBarriosPase(); pintarTodo();
    toast(`${nombreDe(j)} añadido y marcado como que llegó${j.tipo === "adulto" ? " (en Adultos)" : ""}`);
    const barrio = fr.barrio.value;
    fr.reset(); fr.barrio.value = barrio; $("#r-parecidos").hidden = true; $("#r-msg").textContent = "";
    abrirRapido(false);
    sincronizar();
  });

  // ---------------- Confirmar / editar datos y subir permisos (por el líder) ----------------
  const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", pdf: "application/pdf" };
  async function prepararArchivo(file) {
    const ext = (String(file.name).split(".").pop() || "").toLowerCase();
    const type = file.type || MIME[ext] || "";
    if (!Object.values(MIME).includes(type)) throw new Error(`“${file.name}” no es una foto ni un PDF.`);
    if (/^image\/(jpeg|png|webp)$/.test(type) && file.size > 1.2e6) {
      try {
        const bmp = await createImageBitmap(file);
        const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const cv = document.createElement("canvas");
        cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
        cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
        const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.85));
        if (blob && blob.size < file.size) return { blob, type: "image/jpeg", ext: "jpg" };
      } catch { /* si falla, se sube el original */ }
    }
    if (file.size > 10 * 1024 * 1024) throw new Error(`“${file.name}” pesa más de 10 MB.`);
    return { blob: file, type, ext: Object.keys(MIME).find((k) => MIME[k] === type) || ext };
  }
  // Sube los archivos y los añade a la ficha. Devuelve cuántos subió.
  async function subirPermisos(id, tipo, files, alAvanzar) {
    const rutas = [];
    for (let i = 0; i < files.length; i++) {
      if (alAvanzar) alAvanzar(i + 1, files.length);
      const p = await prepararArchivo(files[i]);
      const ruta = `${id}/${tipo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${p.ext}`;
      let r;
      try {
        r = await fetch(`${C.supabaseUrl}/storage/v1/object/${C.bucket}/${ruta}`, {
          method: "POST", headers: { apikey: C.supabaseKey, Authorization: `Bearer ${await token()}`, "Content-Type": p.type, "x-upsert": "false" }, body: p.blob,
        });
      } catch { throw sinRed(); }
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.message || d.error || "No se pudo subir el archivo."); }
      rutas.push(ruta);
    }
    if (rutas.length) await rpc("campamento_lider_adjuntar", { p_id: id, p_tipo: tipo, p_rutas: rutas });
    return rutas.length;
  }
  // Recarga y deja abierta la ficha en la que estaba el líder.
  async function recargarAbierta(id) {
    await cargar();
    const b = $(`.tab:not([hidden]) [data-editar="${CSS.escape(id)}"]`);
    const d = b && b.closest("details");
    if (d) { d.open = true; d.scrollIntoView({ block: "nearest" }); }
  }

  const fe = $("#f-editar"), dlg = $("#dlg-editar");
  let editando = null;
  function opcionesTaller(bloque, actual) {
    return `<option value="">Sin elegir todavía</option>` + datos.talleres.map((t) => {
      const usados = Number(t[`bloque${bloque}`]) || 0;
      const quedan = (Number(t.cupo) || 0) - usados + (actual === t.id ? 1 : 0);
      const lleno = quedan <= 0 && actual !== t.id;
      return `<option value="${esc(t.id)}"${lleno ? " disabled" : ""}>${esc(t.nombre)} — ${lleno ? "lleno" : `quedan ${quedan}`}</option>`;
    }).join("");
  }
  function pintarEstadoForm() {
    const va = fe.asistira.value === "true", joven = editando && editando.tipo !== "adulto";
    $$(".solo-va", fe).forEach((x) => (x.hidden = !va));
    $$(".solo-joven", fe).forEach((x) => { if (!joven) x.hidden = true; });
    $$(".solo-no", fe).forEach((x) => (x.hidden = fe.asistira.value !== "false"));
  }
  function abrirEditar(j) {
    editando = j;
    const c = j.confirmacion || {};
    fe.reset();
    $("#ed-titulo").textContent = j._nuevo ? "Inscribir joven" : j.confirmacion ? "Editar datos" : "Confirmar asistencia";
    $("#ed-sub").textContent = j._nuevo ? "Queda inscrito en la lista (no lo marca como que llegó)." : `${j.nombres} ${j.apellidos} · ${barrioDe(j)}${j.tipo === "adulto" ? " · Adulto" : ""}`;
    $("#ed-aviso-edad").hidden = !!j.confirmacion || j.fuente !== "excel";
    $("#ed-barrio").innerHTML = `<option value="">—</option>` + [...new Set([...C.barrios, "Estaca", "Otro", ...(j.barrio ? [j.barrio] : [])])].map((b) => `<option>${esc(b)}</option>`).join("");
    fe.taller_bloque1.innerHTML = opcionesTaller(1, c.taller_bloque1);
    fe.taller_bloque2.innerHTML = opcionesTaller(2, c.taller_bloque2);
    const val = {
      asistira: j.confirmacion ? String(!!c.asistira) : "true", motivo_no_asiste: c.motivo_no_asiste,
      nombres: j.nombres, apellidos: j.apellidos, edad: j.edad, fecha_nacimiento: j.fecha_nacimiento, genero: j.genero, barrio: j.barrio,
      tutor: j.tutor, telefono1: j.telefono1, telefono2: j.telefono2, telefono_joven: c.telefono_joven,
      contacto_emergencia: c.contacto_emergencia || (j.confirmacion ? "" : j.tutor), tel_emergencia: c.tel_emergencia || (j.confirmacion ? "" : j.telefono1),
      alergias: alergias(j), medicamentos: medicamentos(j), autoadministra: c.autoadministra == null ? "" : String(c.autoadministra),
      dieta_especial: c.dieta_especial, condiciones: c.condiciones, taller_bloque1: c.taller_bloque1, taller_bloque2: c.taller_bloque2,
      comentarios: j._nuevo ? "Inscrito por un líder después del cierre del formulario" : c.comentarios,
    };
    Object.entries(val).forEach(([k, v]) => {
      const el = fe.elements[k];
      if (!el) return;
      if (el instanceof RadioNodeList) el.value = v; else el.value = v ?? "";
    });
    $("#ed-msg").textContent = "";
    pintarEstadoForm();
    dlg.showModal();
    $(".dlg-body", fe).scrollTop = 0;
  }
  fe.addEventListener("change", (e) => { if (e.target.name === "asistira") pintarEstadoForm(); });
  $("#btn-inscribir").addEventListener("click", () =>
    abrirEditar({ _nuevo: true, id: uuid(), tipo: "joven", fuente: "manual", nombres: "", apellidos: "", barrio: $("#f-barrio").value || null, confirmacion: null }));
  $$("[data-cerrar]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-editar]");
    if (!b) return;
    const j = datos.todos.find((x) => x.id === b.dataset.editar);
    if (j) abrirEditar(j);
  });
  fe.addEventListener("submit", async (e) => {
    e.preventDefault();
    const j = editando, msgEd = $("#ed-msg");
    const v = (k) => String(fe.elements[k].value || "").trim();
    const err = (m, k) => { msgEd.textContent = m; if (k) fe.elements[k].focus(); };
    if (!fe.asistira.value) return err("Marca si va o no va.");
    if (!v("nombres")) return err("Escribe el nombre.", "nombres");
    if (!v("apellidos")) return err("Escribe el apellido.", "apellidos");
    if (j._nuevo && !v("barrio")) return err("Elige el barrio.", "barrio");
    if (j._nuevo) {
      const igual = datos.todos.find((x) => norm(`${x.nombres} ${x.apellidos}`).replace(/\s+/g, " ") === norm(`${v("nombres")} ${v("apellidos")}`).replace(/\s+/g, " "));
      if (igual && !confirm(`Ya hay alguien con ese nombre en la lista (${igual.nombres} ${igual.apellidos} · ${barrioDe(igual)}). Si es la misma persona, cancela y usa su ficha. ¿Inscribir de todos modos?`)) return;
    }
    for (const [k, t] of [["telefono1", "teléfono 1"], ["telefono2", "teléfono 2"], ["telefono_joven", "celular del joven"], ["tel_emergencia", "teléfono de emergencia"]])
      if (v(k) && v(k).replace(/\D/g, "").length !== 10) return err(`El ${t} debe tener 10 dígitos.`, k);
    const va = fe.asistira.value === "true";
    if (va && j.tipo !== "adulto" && v("taller_bloque1") && v("taller_bloque1") === v("taller_bloque2")) return err("Elige dos talleres diferentes.", "taller_bloque2");
    const d = { asistira: va };
    ["motivo_no_asiste", "nombres", "apellidos", "edad", "fecha_nacimiento", "genero", "barrio", "tutor", "telefono1", "telefono2", "telefono_joven",
      "contacto_emergencia", "tel_emergencia", "alergias", "medicamentos", "autoadministra", "dieta_especial", "condiciones", "comentarios"].forEach((k) => (d[k] = v(k)));
    if (j.tipo !== "adulto") { d.taller_bloque1 = v("taller_bloque1"); d.taller_bloque2 = v("taller_bloque2"); }
    const btn = $("button[type=submit]", fe), txt = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Guardando…`; msgEd.textContent = "";
    let guardado = false;
    try {
      if (j._nuevo) {
        await rpc("campamento_agregar_rapido", { p_id: j.id, p_datos: { nombres: d.nombres, apellidos: d.apellidos, modo: "inscribir" } });
        j._nuevo = false; j._recien = true; j.confirmacion = { asistira: true }; // si algo falla abajo, el próximo intento solo edita
      }
      const r = await rpc("campamento_lider_guardar", { p_id: j.id, p_datos: d });
      guardado = true;
      let n = 0;
      if (va && r.tipo !== "adulto") {
        for (const [tipo, et] of [["permiso_medico", "permiso médico"], ["autorizacion_imagen", "autorización"]]) {
          const files = [...fe.elements["f_" + tipo].files];
          n += await subirPermisos(j.id, tipo, files, (i, t) => (btn.innerHTML = `<span class="spinner"></span> Subiendo ${et} ${i}/${t}…`));
        }
      }
      dlg.close();
      toast(`${d.nombres} ${d.apellidos}: ${j._recien ? "inscrito" : va ? "confirmado que va" : "marcado que no va"}${n ? ` · ${n} archivo${n > 1 ? "s" : ""} subido${n > 1 ? "s" : ""}` : ""}${r.tipo === "adulto" && j.tipo !== "adulto" ? " · pasó a Adultos (18+)" : ""}`);
      await recargarAbierta(j.id);
    } catch (e2) {
      if (guardado) { dlg.close(); toast(`Los datos se guardaron, pero no se pudo subir un archivo: ${e2.message} Vuelve a subirlo desde su ficha.`, true); recargarAbierta(j.id).catch(() => {}); }
      else { msgEd.textContent = e2.message; if (j._recien) cargar().catch(() => {}); }
    } finally { btn.disabled = false; btn.innerHTML = txt; }
  });

  // Subir permisos directo desde la ficha
  document.addEventListener("change", async (e) => {
    const inp = e.target.closest("[data-subir]");
    if (!inp || !inp.files.length) return;
    const files = [...inp.files], lbl = inp.closest("label"), txt = lbl.firstChild.textContent;
    lbl.classList.add("cargando-btn");
    try {
      const n = await subirPermisos(inp.dataset.id, inp.dataset.subir, files, (i, t) => (lbl.firstChild.textContent = `Subiendo ${i}/${t}…`));
      toast(`${n} archivo${n > 1 ? "s" : ""} subido${n > 1 ? "s" : ""}`);
      await recargarAbierta(inp.dataset.id);
    } catch (err) {
      toast(err.message, true);
      lbl.firstChild.textContent = txt; lbl.classList.remove("cargando-btn"); inp.value = "";
    }
  });
  // Quitar un archivo equivocado
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-quitar]");
    if (!b) return;
    if (!confirm("¿Quitar este archivo de su ficha? Se borra y no se puede recuperar.")) return;
    b.disabled = true;
    try {
      await rpc("campamento_lider_quitar_archivo", { p_id: b.dataset.id, p_ruta: b.dataset.quitar });
      try {
        await fetch(`${C.supabaseUrl}/storage/v1/object/${C.bucket}`, {
          method: "DELETE", headers: { apikey: C.supabaseKey, Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
          body: JSON.stringify({ prefixes: [b.dataset.quitar] }),
        });
      } catch { /* ya no está en la ficha; si no se pudo borrar del almacenamiento no pasa nada */ }
      toast("Archivo quitado");
      await recargarAbierta(b.dataset.id);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  });

  // ---------------- Pestañas ----------------
  function irTab(nombre) {
    try { sessionStorage.setItem("campamento-tab", nombre); } catch { /* */ }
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

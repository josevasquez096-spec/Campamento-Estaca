(() => {
  "use strict";
  const C = window.CAMPAMENTO_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const digits = (s) => String(s || "").replace(/\D/g, "").slice(-10);
  const form = $("#form-adulto");

  const ROLES = [
    ["Líder de Hombres o Mujeres Jóvenes", "🧭"], ["Obispado o liderazgo del barrio", "🏛️"], ["Líder de estaca", "⭐"],
    ["Voluntario/a", "🙌"], ["Padre o madre", "👨‍👩‍👧"], ["Joven adulto (18+)", "🌱"], ["Otro", "✨"],
  ];
  const DIAS = ["Lunes 4", "Martes 5", "Miércoles 6"];
  const AYUDA = [
    ["Cocina", "🍳"], ["Transporte", "🚐"], ["Primeros auxilios / salud", "🩹"], ["Actividades y juegos", "🎯"],
    ["Dar o apoyar un taller", "🎓"], ["Música / devocionales", "🎶"], ["Cuidado nocturno / seguridad", "🔦"], ["Lo que haga falta", "💪"],
  ];

  $("#roles").innerHTML = ROLES.map(([r, e]) => `<label class="choice"><input type="radio" name="rol" value="${esc(r)}"><span>${e} ${esc(r)}</span></label>`).join("");
  $("#dias").innerHTML = DIAS.map((d) => `<label class="choice"><input type="checkbox" name="dias" value="${esc(d)}" checked><span>${esc(d)}</span></label>`).join("");
  $("#ayuda").innerHTML = AYUDA.map(([a, e]) => `<label class="choice"><input type="checkbox" name="ayuda" value="${esc(a)}"><span>${e} ${esc(a)}</span></label>`).join("");
  $("#sel-barrio").innerHTML = `<option value="">Elige tu barrio…</option>` + C.barrios.map((b) => `<option>${esc(b)}</option>`).join("")
    + `<option value="Estaca">Estaca (líder de estaca)</option><option value="Otro">Otro / Rama</option>`;

  // ---------------- Utilidades ----------------
  let toastT;
  function toast(msg, err = false) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (err ? " err" : "");
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast" + (err ? " err" : "")), err ? 6000 : 3500);
  }
  const campo = (n) => form.elements[n];
  const val = (n) => { const e = campo(n); if (!e) return ""; if (e instanceof RadioNodeList) return e.value; return e.type === "checkbox" ? e.checked : e.value.trim(); };
  const marcados = (n) => $$(`[name="${n}"]:checked`, form).map((e) => e.value);
  function marcar(n, ok) { const e = campo(n); const el = e instanceof RadioNodeList ? null : e; if (el) el.classList.toggle("invalid", !ok); return ok; }
  const asiste = () => val("asistira") === "true";

  function refrescar() {
    $("#motivo-wrap").hidden = val("asistira") !== "false";
    $("#parte-asiste").hidden = val("asistira") === "false";
    $("#barrio-otro-wrap").hidden = val("barrio") !== "Otro";
    $("#btn-enviar").textContent = val("asistira") === "false" ? "Enviar respuesta ✉️" : "Inscribirme ✅";
  }
  form.addEventListener("change", refrescar);
  refrescar();

  function validar() {
    if (!val("asistira")) { toast("Cuéntanos si vas o no al campamento 🙏", true); return false; }
    let ok = true;
    ok = marcar("nombres", !!val("nombres")) && ok;
    ok = marcar("apellidos", !!val("apellidos")) && ok;
    ok = marcar("telefono1", digits(val("telefono1")).length === 10) && ok;
    ok = marcar("telefono2", !val("telefono2") || digits(val("telefono2")).length === 10) && ok;
    const edad = val("edad");
    if (edad && +edad < 18) {
      marcar("edad", false);
      toast("Este formulario es para mayores de 18. Si eres joven, usa el formulario de jóvenes.", true);
      return false;
    }
    if (asiste()) {
      ok = marcar("edad", !!edad) && ok;
      ok = marcar("genero", !!val("genero")) && ok;
      ok = marcar("barrio", !!val("barrio")) && ok;
      if (val("barrio") === "Otro") ok = marcar("barrio_otro", !!val("barrio_otro")) && ok;
    }
    if (!ok) { toast("Revisa los campos marcados en rojo. Los teléfonos llevan 10 dígitos.", true); return false; }
    if (asiste()) {
      if (!val("rol")) { toast("Elige cómo participas 🤝", true); $("#roles").scrollIntoView({ behavior: "smooth", block: "center" }); return false; }
      if (!marcados("dias").length) { toast("Marca al menos un día.", true); return false; }
      if (!val("acepta_normas")) { toast("Lee y acepta las normas para adultos.", true); return false; }
    }
    return true;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!validar()) return;
    const btn = $("#btn-enviar");
    const txt = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Enviando…`;
    const barrio = val("barrio") === "Otro" ? val("barrio_otro") : val("barrio");
    const d = {
      asistira: asiste(), motivo_no_asiste: val("motivo_no_asiste"),
      nombres: val("nombres"), apellidos: val("apellidos"), edad: val("edad"), genero: val("genero"), barrio,
      telefono1: val("telefono1"), telefono2: val("telefono2"), correo: val("correo"),
      rol: asiste() ? val("rol") : "", dias: asiste() ? marcados("dias") : [], ayuda: asiste() ? marcados("ayuda") : [],
      alergias: val("alergias"), medicamentos: val("medicamentos"), dieta_especial: val("dieta_especial"), condiciones: val("condiciones"),
      contacto_emergencia: val("contacto_emergencia"), tel_emergencia: val("tel_emergencia"),
      acepta_normas: val("acepta_normas"), comentarios: val("comentarios"),
    };
    try {
      let r;
      try {
        r = await fetch(`${C.supabaseUrl}/rest/v1/rpc/campamento_adulto`, {
          method: "POST",
          headers: { apikey: C.supabaseKey, Authorization: `Bearer ${C.supabaseKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ p_datos: d }),
        });
      } catch { throw new Error("No hay conexión. Revisa tu internet e inténtalo otra vez."); }
      const res = await r.json().catch(() => null);
      if (!r.ok) throw new Error((res && res.message) || "Algo salió mal. Inténtalo otra vez.");
      exito(res, d);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false; btn.innerHTML = txt;
    }
  });

  function exito(res, d) {
    const primer = esc(String(res.nombres || d.nombres).split(" ")[0]);
    form.hidden = true;
    const ex = $("#exito");
    ex.hidden = false;
    ex.innerHTML = res.asistira
      ? `<div class="success"><div class="big-emoji">🙌</div><h3>¡Gracias, ${primer}!</h3>
          <p>${res.actualizado ? "Actualizamos tu inscripción" : "Quedaste inscrito/a"} como <b>${esc(d.rol)}</b> para el campamento del <b>4 al 6 de enero de 2027</b>.</p>
          <p class="muted">Días: ${esc(d.dias.join(", "))}${d.ayuda.length ? ` · Ayudarás en: ${esc(d.ayuda.join(", "))}` : ""}</p>
          <p class="muted">Si necesitas cambiar algo, vuelve a llenar el formulario con el mismo nombre y teléfono.</p>
          <div class="nav-row"><a class="btn btn-ghost" href="./">Ir a la página del campamento</a><button class="btn btn-glow" type="button" id="btn-otra">Inscribir a otro adulto</button></div></div>`
      : `<div class="success"><div class="big-emoji">💛</div><h3>Gracias por avisarnos, ${primer}.</h3>
          <p class="muted">Si cambias de idea, vuelve a llenar el formulario con el mismo nombre y teléfono.</p>
          <div class="nav-row"><a class="btn btn-ghost" href="./">Ir a la página del campamento</a></div></div>`;
    const otra = $("#btn-otra");
    if (otra) otra.addEventListener("click", () => {
      form.reset(); refrescar(); $$(".invalid", form).forEach((x) => x.classList.remove("invalid"));
      ex.hidden = true; form.hidden = false; $("#wizard").scrollIntoView({ behavior: "smooth" });
    });
    $("#wizard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
})();

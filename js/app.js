(() => {
  "use strict";
  const C = window.CAMPAMENTO_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const digits = (s) => String(s || "").replace(/\D/g, "").slice(-10);
  const NADA = /^(ninguna?s?|no|n\/?a|nada|no tengo|-|\.)$/i;

  const state = {
    step: 1,
    joven: null,          // registro devuelto por el servidor
    tel: null,            // teléfono con el que se verificó
    talleres: [],
    sel: { 1: null, 2: null },
    files: { permiso_medico: [], autorizacion_imagen: [] },
  };

  // ---------------- API ----------------
  async function rpc(fn, args) {
    let r;
    try {
      r = await fetch(`${C.supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: C.supabaseKey, Authorization: `Bearer ${C.supabaseKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(args || {}),
      });
    } catch {
      throw new Error("No hay conexión. Revisa tu internet e inténtalo otra vez.");
    }
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error((data && data.message) || "Algo salió mal. Inténtalo otra vez.");
    return data;
  }

  const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", pdf: "application/pdf" };
  const extOf = (name) => (String(name).split(".").pop() || "").toLowerCase();

  async function upload(path, blob, type) {
    let r;
    try {
      r = await fetch(`${C.supabaseUrl}/storage/v1/object/${C.bucket}/${path}`, {
        method: "POST",
        headers: { apikey: C.supabaseKey, Authorization: `Bearer ${C.supabaseKey}`, "Content-Type": type, "x-upsert": "false" },
        body: blob,
      });
    } catch {
      throw new Error("No hay conexión para subir el archivo.");
    }
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d.message || d.error || "No se pudo subir el archivo.");
    }
  }

  // Reduce fotos grandes para que suban rápido con datos móviles
  async function prepararArchivo(file) {
    const ext = extOf(file.name);
    let type = file.type || MIME[ext] || "";
    if (!Object.values(MIME).includes(type)) throw new Error(`“${file.name}” no es una foto ni un PDF.`);
    if (/^image\/(jpeg|png|webp)$/.test(type) && file.size > 1.2e6) {
      try {
        const bmp = await createImageBitmap(file);
        const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const cv = document.createElement("canvas");
        cv.width = Math.round(bmp.width * k);
        cv.height = Math.round(bmp.height * k);
        cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
        const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.85));
        if (blob && blob.size < file.size) return { blob, type: "image/jpeg", ext: "jpg" };
      } catch { /* si falla, subimos el original */ }
    }
    if (file.size > 10 * 1024 * 1024) throw new Error(`“${file.name}” pesa más de 10 MB.`);
    return { blob: file, type, ext: Object.keys(MIME).find((k) => MIME[k] === type) || ext };
  }

  // ---------------- UI helpers ----------------
  let toastT;
  function toast(msg, err = false) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (err ? " err" : "");
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast" + (err ? " err" : "")), err ? 6000 : 3500);
  }
  function busy(btn, on, text) {
    if (on) { btn.dataset.txt = btn.innerHTML; btn.innerHTML = `<span class="spinner"></span> ${text || "Un momento…"}`; btn.disabled = true; }
    else { btn.innerHTML = btn.dataset.txt || btn.innerHTML; btn.disabled = false; }
  }
  const field = (name) => $(`#wizard [name="${name}"]`);
  function val(name) {
    const els = $$(`#wizard [name="${name}"]`);
    if (!els.length) return "";
    if (els[0].type === "radio") return (els.find((e) => e.checked) || {}).value || "";
    if (els[0].type === "checkbox") return els[0].checked;
    return els[0].value.trim();
  }
  function setVal(name, v) {
    const els = $$(`#wizard [name="${name}"]`);
    if (!els.length || v === undefined || v === null) return;
    if (els[0].type === "radio") els.forEach((e) => (e.checked = String(e.value) === String(v)));
    else if (els[0].type === "checkbox") els[0].checked = !!v;
    else els[0].value = v;
  }
  function marcar(name, ok) {
    const el = field(name);
    if (el) el.classList.toggle("invalid", !ok);
    return ok;
  }

  // ---------------- Pasos ----------------
  const asiste = () => val("asistira") === "true";

  function irA(n) {
    state.step = n;
    $("#toast").className = "toast";
    $$(".pane").forEach((p) => (p.hidden = +p.dataset.pane !== n));
    $$("#steps li").forEach((li) => {
      const s = +li.dataset.step;
      li.classList.toggle("active", s === n);
      li.classList.toggle("done", s < n || n === 6);
    });
    $("#progress-bar").style.width = `${Math.min(100, ((n - 1) / 5) * 100)}%`;
    const nextBtn = $('[data-pane="2"] [data-next]');
    nextBtn.textContent = val("asistira") === "false" ? "Enviar respuesta ✉️" : "Siguiente →";
    if (state.listo) $("#wizard").scrollIntoView({ behavior: "smooth", block: "start" });
    if (n === 4) cargarTalleres();
    if (n === 5) pintarBadges();
  }

  function validar(n) {
    if (n === 2) {
      let ok = true;
      if (!val("asistira")) { toast("Cuéntanos si vas o no al campamento 🙏", true); return false; }
      ok = marcar("nombres", !!val("nombres")) && ok;
      ok = marcar("apellidos", !!val("apellidos")) && ok;
      ok = marcar("telefono1", digits(val("telefono1")).length === 10) && ok;
      const t2 = val("telefono2");
      ok = marcar("telefono2", !t2 || digits(t2).length === 10) && ok;
      const nac = val("fecha_nacimiento");
      const adulto = +val("edad") >= 18 || (!!nac && new Date(nac + "T00:00:00") <= new Date(2027 - 18, 0, 4));
      $("#aviso-adulto").hidden = !adulto;
      if (adulto) { marcar(+val("edad") >= 18 ? "edad" : "fecha_nacimiento", false); $("#aviso-adulto").scrollIntoView({ behavior: "smooth", block: "center" }); return false; }
      if (asiste()) {
        ok = marcar("barrio", !!val("barrio")) && ok;
        if (val("barrio") === "Otro") ok = marcar("barrio_otro", !!val("barrio_otro")) && ok;
        ok = marcar("edad", !!val("edad")) && ok;
        ok = marcar("genero", !!val("genero")) && ok;
      }
      if (!ok) toast("Revisa los campos marcados en rojo. Los teléfonos llevan 10 dígitos.", true);
      return ok;
    }
    if (n === 3) {
      const meds = val("medicamentos");
      if (meds && !NADA.test(meds) && !val("autoadministra")) {
        toast("Dinos si puedes tomarte tus medicamentos tú solo/a.", true);
        return false;
      }
      return true;
    }
    if (n === 4) {
      if (!state.sel[1] || !state.sel[2]) { toast("Elige un taller en cada bloque 🎯", true); return false; }
      return true;
    }
    if (n === 5) {
      if (!val("acepta_normas")) { toast("Debes aceptar las normas del campamento.", true); return false; }
      return true;
    }
    return true;
  }

  $$("[data-next]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.preventDefault();
      const n = state.step;
      if (!validar(n)) return;
      if (n === 2 && !asiste()) return enviar(b);
      irA(n + 1);
    })
  );
  $$("[data-prev]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); irA(Math.max(1, state.step - 1)); }));
  $$('[name="asistira"]').forEach((r) =>
    r.addEventListener("change", () => {
      $("#motivo-wrap").hidden = asiste();
      $('[data-pane="2"] [data-next]').textContent = asiste() ? "Siguiente →" : "Enviar respuesta ✉️";
      if (asiste()) confeti(60);
    })
  );
  $$('[name="autoadministra"]').forEach((r) => r.addEventListener("change", () => ($("#auto-no").hidden = val("autoadministra") !== "false")));
  $("#wizard").addEventListener("input", (e) => e.target.classList?.remove("invalid"));

  // Barrios
  const selB = $("#sel-barrio");
  selB.innerHTML = `<option value="">Elige tu barrio…</option>` + C.barrios.map((b) => `<option>${esc(b)}</option>`).join("") + `<option value="Otro">Otro / Rama</option>`;
  selB.addEventListener("change", () => ($("#barrio-otro-wrap").hidden = selB.value !== "Otro"));

  // ---------------- Paso 1: búsqueda ----------------
  const res = $("#buscar-resultado");
  $("#form-buscar").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nombre = e.target.nombre.value.trim();
    const tel = e.target.telefono.value.trim();
    const okN = marcar("nombre", nombre.length >= 2);
    const okT = marcar("telefono", digits(tel).length === 10);
    if (!okN || !okT) return toast("Escribe tu nombre y un teléfono de 10 dígitos.", true);
    const btn = $("#btn-buscar");
    busy(btn, true, "Buscando…");
    try {
      const todos = await rpc("campamento_buscar", { p_nombre: nombre, p_telefono: tel });
      const lista = todos.filter((j) => j.tipo !== "adulto");
      state.tel = tel;
      if (!lista.length && todos.length) {
        res.innerHTML = `<div class="result ok"><b>🧑 Estás inscrito/a como adulto, líder o voluntario.</b><p class="muted">Para ver o cambiar tu inscripción usa el formulario de adultos (no necesitas permisos ni talleres).</p>
          <a class="btn btn-glow" href="adultos.html">Ir al formulario de adultos →</a></div>`;
      } else if (!lista.length) {
        res.innerHTML = `<div class="result miss"><b>🤔 No te encontramos.</b><p class="muted">Aquí solo están los jóvenes del <b>campamento pasado (2026)</b>. Prueba con otro teléfono (el de tu papá, mamá o tutor) o con tu apellido. Si no fuiste el año pasado, regístrate como nuevo/a.</p>
          <button class="btn btn-ghost" type="button" data-nuevo>Registrarme como nuevo/a ✍️</button></div>`;
        $("[data-nuevo]", res).addEventListener("click", nuevo);
      } else if (lista.length === 1) {
        elegir(lista[0]);
      } else {
        res.innerHTML = `<div class="result ok"><b>Encontramos a varias personas. ¿Quién eres?</b>${lista
          .map((j, i) => `<button type="button" class="pick" data-i="${i}"><span>${esc(j.nombres)} ${esc(j.apellidos)}</span><span class="muted">${esc(j.barrio || j.barrio_original || "")} →</span></button>`)
          .join("")}</div>`;
        $$(".pick", res).forEach((b) => b.addEventListener("click", () => elegir(lista[+b.dataset.i])));
      }
    } catch (err) {
      toast(err.message, true);
    } finally {
      busy(btn, false);
    }
  });

  function limpiarForm() {
    $$("#wizard [name]").forEach((el) => {
      if (el.closest("#form-buscar")) return;
      if (el.type === "radio" || el.type === "checkbox") el.checked = false;
      else el.value = "";
      el.classList.remove("invalid");
    });
    state.sel = { 1: null, 2: null };
    state.files = { permiso_medico: [], autorizacion_imagen: [] };
    $$(".thumbs").forEach((t) => (t.innerHTML = ""));
    $("#motivo-wrap").hidden = true;
    $("#barrio-otro-wrap").hidden = true;
    $("#auto-no").hidden = true;
    $("#aviso-adulto").hidden = true;
  }

  function nuevo() {
    limpiarForm();
    state.joven = null;
    state.tel = null;
    const f = $("#form-buscar");
    setVal("nombres", f.nombre.value.trim());
    setVal("telefono1", f.telefono.value.trim());
    $("#saludo").innerHTML = `<div class="hello"><b>¡Bienvenido/a! 🎉</b><br>Llena tus datos para inscribirte y confirmar.</div>`;
    irA(2);
  }
  $("#btn-nuevo").addEventListener("click", nuevo);

  function elegir(j) {
    limpiarForm();
    state.joven = j;
    const c = j.confirmacion || {};
    // Datos del campamento pasado: la edad ya cambió, así que solo la ponemos si respondió este año
    const delAnoPasado = !j.confirmacion;
    ["nombres", "apellidos", "fecha_nacimiento", "genero", "tutor", "telefono1", "telefono2"].forEach((k) => setVal(k, j[k]));
    if (!delAnoPasado) setVal("edad", j.edad);
    ["alergias", "medicamentos"].forEach((k) => {
      const v = c[k] ?? j[k];
      setVal(k, v && !NADA.test(v) ? v : "");
    });
    if (j.barrio && C.barrios.includes(j.barrio)) setVal("barrio", j.barrio);
    else if (j.barrio) { setVal("barrio", "Otro"); setVal("barrio_otro", j.barrio.replace(/^Otro:\s*/, "")); $("#barrio-otro-wrap").hidden = false; }
    ["telefono_joven", "correo", "contacto_emergencia", "tel_emergencia", "dieta_especial", "condiciones", "otras_necesidades", "motivo_no_asiste", "comentarios"].forEach((k) => setVal(k, c[k]));
    if (c.asistira !== undefined && c.asistira !== null) setVal("asistira", String(c.asistira));
    if (c.autoadministra !== undefined && c.autoadministra !== null) setVal("autoadministra", String(c.autoadministra));
    setVal("acepta_normas", c.acepta_normas);
    $("#motivo-wrap").hidden = c.asistira !== false;
    $("#auto-no").hidden = c.autoadministra !== false;
    state.sel = { 1: c.taller_bloque1 || null, 2: c.taller_bloque2 || null };

    const primer = esc(String(j.nombres).split(" ")[0]);
    const pista = !j.barrio && j.barrio_original ? `<br><span class="muted">En el campamento pasado escribiste “${esc(j.barrio_original)}”. Elige tu barrio de la lista.</span>` : "";
    $("#saludo").innerHTML = c.asistira !== undefined
      ? `<div class="hello"><b>¡Hola de nuevo, ${primer}! 👋</b><br>Ya habías respondido. Puedes revisar y actualizar lo que quieras.${pista}</div>`
      : `<div class="hello"><b>¡Te encontramos, ${primer}! 🎉</b><br>Llenamos tus datos con lo que pusiste en el <b>campamento pasado (2026)</b>. Pueden haber cambiado: revisa teléfonos, barrio, alergias y medicamentos, y <b>escribe tu edad actual</b>.${pista}</div>`;
    confeti(80);
    irA(2);
  }

  // ---------------- Paso 4: talleres ----------------
  async function cargarTalleres() {
    try {
      state.talleres = await rpc("campamento_cupos");
    } catch (err) {
      toast(err.message, true);
    }
    pintarTalleres();
  }

  function pintarTalleres() {
    if (!state.talleres.length) {
      $("#talleres-1").innerHTML = `<p class="muted">No pudimos cargar los talleres. <button type="button" class="btn btn-ghost" data-reintentar>Reintentar</button></p>`;
      $("#talleres-2").innerHTML = "";
      $("[data-reintentar]").addEventListener("click", cargarTalleres);
      return;
    }
    const mio = (state.joven && state.joven.confirmacion && state.joven.confirmacion.asistira) ? state.joven.confirmacion : {};
    [1, 2].forEach((b) => {
      const otro = state.sel[b === 1 ? 2 : 1];
      const cont = $(`#talleres-${b}`);
      cont.innerHTML = state.talleres
        .map((t) => {
          const propio = mio[`taller_bloque${b}`] === t.id ? 1 : 0;
          const usados = t[`bloque${b}`] - propio + (state.sel[b] === t.id ? 1 : 0);
          const libres = Math.max(0, t.cupo - usados);
          const lleno = t[`bloque${b}`] - propio >= t.cupo;
          const sel = state.sel[b] === t.id;
          const dis = (!sel && lleno) || otro === t.id;
          const pct = Math.min(100, (usados / t.cupo) * 100);
          const nota = otro === t.id ? "Ya lo elegiste en el otro bloque" : lleno && !sel ? `<span class="full">¡Lleno!</span>` : `Quedan ${libres} cupos`;
          return `<button type="button" class="taller${sel ? " selected" : ""}" data-id="${esc(t.id)}" ${dis ? "disabled" : ""} aria-pressed="${sel}">
            <span class="em">${esc(t.emoji)}</span><b>${esc(t.nombre)}</b><p>${esc(t.descripcion)}</p>
            <div class="bar"><i style="width:${pct}%"></i></div><small>${nota}</small></button>`;
        })
        .join("");
      $$(".taller", cont).forEach((btn) =>
        btn.addEventListener("click", () => {
          state.sel[b] = state.sel[b] === btn.dataset.id ? null : btn.dataset.id;
          pintarTalleres();
          if (state.sel[b]) confeti(25, btn);
        })
      );
    });
  }

  // ---------------- Paso 5: archivos ----------------
  $("#link-medico").href = C.formularioMedico;
  if (C.formularioImagen) { $("#link-imagen").href = C.formularioImagen; $("#link-imagen").hidden = false; $("#nota-imagen").hidden = true; }

  function pintarBadges() {
    const c = (state.joven && state.joven.confirmacion) || {};
    $$(".upload-card").forEach((card) => {
      const tipo = card.dataset.tipo;
      const previos = c[`n_${tipo}`] || 0;
      const nuevos = state.files[tipo].length;
      const badge = $("[data-badge]", card);
      if (previos || nuevos) {
        badge.className = "badge ok";
        badge.textContent = previos ? `✅ ${previos} subido${previos > 1 ? "s" : ""}${nuevos ? ` + ${nuevos}` : ""}` : `📎 ${nuevos} listo${nuevos > 1 ? "s" : ""}`;
      } else {
        badge.className = "badge";
        badge.textContent = "Pendiente";
      }
    });
  }

  function pintarThumbs(card) {
    const tipo = card.dataset.tipo;
    const cont = $(".thumbs", card);
    cont.innerHTML = "";
    state.files[tipo].forEach((f, i) => {
      const d = document.createElement("div");
      const esImg = /^image\/(jpeg|png|webp|gif)$/.test(f.type);
      d.className = "thumb" + (esImg ? "" : " pdf");
      if (esImg) {
        const img = document.createElement("img");
        img.src = URL.createObjectURL(f);
        img.alt = f.name;
        img.onload = () => URL.revokeObjectURL(img.src);
        d.appendChild(img);
      } else {
        d.appendChild(document.createTextNode(f.name.length > 18 ? f.name.slice(0, 15) + "…" : f.name));
      }
      const x = document.createElement("button");
      x.type = "button";
      x.className = "x";
      x.textContent = "×";
      x.setAttribute("aria-label", `Quitar ${f.name}`);
      x.onclick = () => { state.files[tipo].splice(i, 1); pintarThumbs(card); pintarBadges(); };
      d.appendChild(x);
      cont.appendChild(d);
    });
  }

  $$(".upload-card").forEach((card) => {
    const input = $("input[type=file]", card);
    const drop = $(".drop", card);
    const agregar = (files) => {
      for (const f of files) {
        const type = f.type || MIME[extOf(f.name)];
        if (!Object.values(MIME).includes(type)) { toast(`“${f.name}” no es una foto ni un PDF.`, true); continue; }
        if (f.size > 25 * 1024 * 1024) { toast(`“${f.name}” es demasiado grande.`, true); continue; }
        state.files[card.dataset.tipo].push(f);
      }
      pintarThumbs(card);
      pintarBadges();
    };
    input.addEventListener("change", () => { agregar(input.files); input.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => agregar(e.dataTransfer.files));
  });

  // ---------------- Enviar ----------------
  function datos() {
    const barrio = val("barrio") === "Otro" ? `Otro: ${val("barrio_otro")}` : val("barrio");
    const d = {
      asistira: asiste(),
      nombres: val("nombres"), apellidos: val("apellidos"), edad: val("edad"), fecha_nacimiento: val("fecha_nacimiento"),
      genero: val("genero"), barrio, tutor: val("tutor"), telefono1: val("telefono1"), telefono2: val("telefono2"),
      telefono_joven: val("telefono_joven"), correo: val("correo"),
      contacto_emergencia: val("contacto_emergencia"), tel_emergencia: val("tel_emergencia"),
      motivo_no_asiste: asiste() ? "" : val("motivo_no_asiste"),
      alergias: val("alergias"), medicamentos: val("medicamentos"), autoadministra: val("autoadministra"),
      dieta_especial: val("dieta_especial"), condiciones: val("condiciones"), otras_necesidades: val("otras_necesidades"),
      taller_bloque1: asiste() ? state.sel[1] : null, taller_bloque2: asiste() ? state.sel[2] : null,
      acepta_normas: !!val("acepta_normas"), comentarios: val("comentarios"),
    };
    return d;
  }

  async function enviar(btn) {
    busy(btn, true, "Guardando…");
    try {
      const d = datos();
      const r = await rpc("campamento_guardar", { p_id: state.joven ? state.joven.id : null, p_telefono: state.tel, p_datos: d });
      if (!state.joven) state.tel = d.telefono1;
      state.joven = r;

      for (const tipo of Object.keys(state.files)) {
        const lista = state.files[tipo];
        if (!lista.length) continue;
        const rutas = [];
        for (let i = 0; i < lista.length; i++) {
          busy(btn, false); busy(btn, true, `Subiendo ${tipo === "permiso_medico" ? "permiso médico" : "autorización"} ${i + 1}/${lista.length}…`);
          const p = await prepararArchivo(lista[i]);
          const ruta = `${r.id}/${tipo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${p.ext}`;
          await upload(ruta, p.blob, p.type);
          rutas.push(ruta);
        }
        state.joven = await rpc("campamento_adjuntar", { p_id: r.id, p_telefono: state.tel, p_tipo: tipo, p_rutas: rutas });
        state.files[tipo] = [];
        $$(".upload-card").forEach((c) => c.dataset.tipo === tipo && pintarThumbs(c));
      }
      exito();
    } catch (err) {
      toast(state.joven ? `${err.message} Tu confirmación sí quedó guardada; vuelve a intentar subir los archivos.` : err.message, true);
      pintarBadges();
    } finally {
      busy(btn, false);
    }
  }
  $("#btn-enviar").addEventListener("click", (e) => { e.preventDefault(); if (validar(5)) enviar(e.currentTarget); });

  function exito() {
    const j = state.joven;
    const c = j.confirmacion || {};
    const nombreTaller = (id) => { const t = state.talleres.find((x) => x.id === id); return t ? `${t.emoji} ${t.nombre}` : "—"; };
    const primer = esc(String(j.nombres).split(" ")[0]);
    let html;
    if (c.asistira) {
      const med = c.n_permiso_medico ? `<span class="okc">✅ Permiso médico</span>` : `<span class="pending">⏳ Falta permiso médico</span>`;
      const img = c.n_autorizacion_imagen ? `<span class="okc">✅ Autorización imagen</span>` : `<span class="pending">⏳ Falta autorización imagen</span>`;
      const tomaMeds = c.medicamentos && !NADA.test(c.medicamentos);
      html = `<div class="success"><h3>¡Nos vemos en el campamento, ${primer}! 🎉</h3>
        <p class="muted">Tu asistencia quedó confirmada. Toma captura de tu pasaporte de campista 📸</p>
        <div class="passport">
          <header><small>Pasaporte del campista · 2027</small><b>${esc(j.nombres)} ${esc(j.apellidos)}</b></header>
          <div class="body">
            <div><div class="k">Barrio</div><div class="v">${esc(j.barrio || "—")}</div></div>
            <div><div class="k">Taller · Bloque 1 (9:00)</div><div class="v">${esc(nombreTaller(c.taller_bloque1))}</div></div>
            <div><div class="k">Taller · Bloque 2 (10:00)</div><div class="v">${esc(nombreTaller(c.taller_bloque2))}</div></div>
            <div><div class="k">Salida</div><div class="v">Lunes 4 de enero · 6:30 a. m. en tu capilla</div></div>
          </div>
          <div class="stub">${med}${img}</div>
        </div>
        ${tomaMeds ? `<div class="alert-red slim">💊 <b>No olvides llevar tus medicamentos:</b> ${esc(c.medicamentos)}</div>` : `<div class="alert-red slim">💊 <b>Si tomas algún medicamento, llévalo</b> y avísanos aquí si aún no lo anotaste.</div>`}
        ${!c.n_permiso_medico || !c.n_autorizacion_imagen ? `<p class="muted">Puedes volver a esta página cuando tengas los permisos <b>firmados por tus padres o tutor</b>: búscate con tu nombre y teléfono y súbelos en el paso 5.</p>` : ""}
        <div class="row" style="justify-content:center;margin-top:12px">
          <button class="btn btn-ghost" data-editar>✏️ Editar mi respuesta</button>
          <a class="btn btn-glow" href="#llevar">🎒 ¿Qué llevo?</a>
        </div></div>`;
    } else {
      html = `<div class="success"><h3>Gracias por avisarnos, ${primer} 💛</h3>
        <p class="muted">Te vamos a extrañar. Si cambian tus planes, vuelve aquí y actualiza tu respuesta.</p>
        <div class="row" style="justify-content:center"><button class="btn btn-ghost" data-editar>✏️ Cambiar mi respuesta</button></div></div>`;
    }
    $("#exito").innerHTML = html;
    $("[data-editar]").addEventListener("click", () => elegir(state.joven));
    irA(6);
    if (c.asistira) confeti(220);
  }

  // ---------------- Cuenta regresiva ----------------
  const meta = new Date(C.inicio).getTime();
  function tick() {
    const ms = Math.max(0, meta - Date.now());
    const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4), s = Math.floor((ms % 6e4) / 1e3);
    $("#cd-d").textContent = d;
    $("#cd-h").textContent = String(h).padStart(2, "0");
    $("#cd-m").textContent = String(m).padStart(2, "0");
    $("#cd-s").textContent = String(s).padStart(2, "0");
  }
  tick();
  setInterval(tick, 1000);

  // ---------------- Lista de qué llevar ----------------
  const ITEMS = [
    ["meds", "💊 MIS MEDICAMENTOS (en su empaque, para 3 días)"],
    ["permisos", "📄 Permiso médico y autorización de imagen FIRMADOS por tus padres"],
    ["escrituras", "📖 Escrituras / Biblia y libreta"],
    ["ropa", "👕 Ropa cómoda para 3 días"],
    ["glow", "✨ Camiseta blanca o neón para la Glow Party"],
    ["deporte", "👟 Ropa y tenis para actividades"],
    ["aseo", "🧴 Artículos de aseo personal y toalla"],
    ["cama", "🛏️ Sábana, almohada o saco de dormir"],
    ["linterna", "🔦 Linterna"],
    ["agua", "💧 Botella de agua reutilizable"],
    ["sol", "🧢 Gorra, protector solar y repelente"],
    ["cargador", "🔌 Cargador del celular"],
  ];
  let marcados = {};
  try { marcados = JSON.parse(localStorage.getItem("campamento-llevar") || "{}"); } catch { marcados = {}; }
  const ul = $("#checklist");
  ul.innerHTML = ITEMS.map(([k, t]) => `<li class="${k === "meds" ? "meds" : ""}"><label><input type="checkbox" data-k="${k}" ${marcados[k] ? "checked" : ""}><span>${t}</span></label></li>`).join("");
  function progreso() {
    const n = Object.values(marcados).filter(Boolean).length;
    $("#check-bar").style.width = `${(n / ITEMS.length) * 100}%`;
    $("#check-count").textContent = n === ITEMS.length ? "¡Maleta lista! 🎉" : `${n} de ${ITEMS.length} listos`;
  }
  ul.addEventListener("change", (e) => {
    const k = e.target.dataset.k;
    marcados[k] = e.target.checked;
    try { localStorage.setItem("campamento-llevar", JSON.stringify(marcados)); } catch { /* sin almacenamiento */ }
    progreso();
    if (Object.values(marcados).filter(Boolean).length === ITEMS.length) confeti(150);
  });
  progreso();

  // ---------------- Confeti ----------------
  const cv = $("#confetti");
  const cx = cv.getContext("2d");
  let piezas = [], anim = null;
  const COLORES = ["#ffd23f", "#ff4fa3", "#2de2e6", "#b6ff3b", "#ffb13b", "#ffffff"];
  function confeti(n = 120, origen) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cv.width = innerWidth * devicePixelRatio;
    cv.height = innerHeight * devicePixelRatio;
    let ox = innerWidth / 2, oy = innerHeight / 3;
    if (origen) { const r = origen.getBoundingClientRect(); ox = r.left + r.width / 2; oy = r.top + r.height / 2; }
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 8;
      piezas.push({ x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6, r: 4 + Math.random() * 5, c: COLORES[i % COLORES.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, vida: 90 + Math.random() * 60 });
    }
    if (!anim) anim = requestAnimationFrame(frame);
  }
  function frame() {
    const k = devicePixelRatio;
    cx.clearRect(0, 0, cv.width, cv.height);
    piezas = piezas.filter((p) => p.vida-- > 0 && p.y < innerHeight + 20);
    for (const p of piezas) {
      p.vy += 0.28; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      cx.save();
      cx.translate(p.x * k, p.y * k);
      cx.rotate(p.rot);
      cx.globalAlpha = Math.min(1, p.vida / 30);
      cx.fillStyle = p.c;
      cx.fillRect(-p.r * k, -p.r * 0.5 * k, p.r * 2 * k, p.r * k);
      cx.restore();
    }
    anim = piezas.length ? requestAnimationFrame(frame) : (cx.clearRect(0, 0, cv.width, cv.height), null);
  }

  irA(1);
  state.listo = true;

  // ---------------- Inscripciones abiertas o cerradas (lo deciden los líderes) ----------------
  function cerrarInscripciones() {
    $("#wizard").hidden = true;
    $("#confirmar-sub").hidden = true;
    $("#cerrado").hidden = false;
    $("#confirmar-titulo").textContent = "Inscripciones cerradas";
    $("#cta-hero").textContent = "Inscripciones cerradas 🔒";
    $("#cta-nav").textContent = "Cerradas";
  }
  rpc("campamento_inscripciones_abiertas")
    .then((abiertas) => { if (abiertas === false) cerrarInscripciones(); else $("#wizard").hidden = false; })
    .catch(() => { $("#wizard").hidden = false; }); // sin conexión: el servidor igual bloquea si están cerradas
})();

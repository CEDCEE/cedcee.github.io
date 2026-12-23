// ====== DATOS CONSTANTES DE PAGO MÓVIL (EDITA AQUÍ) ======
const PAGO_MOVIL = [
    { label: "Banco", value: "Banco de Venezuela (0102)" },
    { label: "Teléfono", value: "0424-5754821" },
    { label: "Cédula / RIF", value: "V-31835880" },
    { label: "Titular", value: "Secretaría de Finanzas del CEDCEE" }
];

// ====== CONFIGURACIÓN DE SUPABASE (EDITA AQUÍ) ======
// ====== CONFIGURACIÓN DE SUPABASE ======
const SUPABASE_URL = "https://fusujexhszbpzcnraijl.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable__Foa6jcmOrzT3n140T8yWA_TlR98mZ4";

const isSupabaseConfigured =
    SUPABASE_URL.startsWith("https://") &&
    Boolean(SUPABASE_ANON_KEY);

const sb =
    window.supabase && isSupabaseConfigured
        ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
        : null;

let movimientos = [];
let currentUser = null;

// ====== UTILIDADES ======
const fmtBs = (n) =>
    "Bs. " +
    Number(n || 0).toLocaleString("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );

function copyText(btn, text) {
    navigator.clipboard.writeText(text).then(() => {
        const old = btn.textContent;
        btn.textContent = "¡Copiado!";
        setTimeout(() => { btn.textContent = old; }, 1400);
    });
}

function showLedgerMessage(text, isError = false) {
    const ul = document.getElementById("movimientos-list");
    ul.innerHTML = `<li class="empty-state ${isError ? "is-error" : ""}">${esc(text)}</li>`;
}

// ====== PAGO MÓVIL (SIEMPRE VISIBLE) ======
function renderPagoMovil() {
    const dl = document.getElementById("pago-movil-dl");
    dl.innerHTML = PAGO_MOVIL.map(({ label, value }) => {
        const safe = esc(value);
        return `
      <div class="pm-row">
        <div class="pm-info">
          <div class="pm-key">${esc(label)}</div>
          <div class="pm-val">${safe}</div>
        </div>
        <button type="button" class="copy-btn" data-copy="${safe}">Copiar</button>
      </div>`;
    }).join("");

    dl.querySelectorAll(".copy-btn").forEach((btn) => {
        btn.addEventListener("click", () => copyText(btn, btn.dataset.copy));
    });
}

// ====== NAVEGACIÓN ======
function syncRoute() {
    const isAdmin = location.hash === "#/admin";
    document.getElementById("view-public").classList.toggle("hidden", isAdmin);
    document.getElementById("view-admin").classList.toggle("hidden", !isAdmin);
    if (isAdmin) renderAdminState();
}
window.addEventListener("hashchange", syncRoute);

// ====== CARGA DE MOVIMIENTOS ======
async function loadMovimientos() {
    if (!sb) {
        showLedgerMessage(
            "Configura SUPABASE_URL y SUPABASE_ANON_KEY en app.js para cargar los movimientos.",
            true
        );
        document.getElementById("mov-count").textContent = "Sin conexión";
        return;
    }

    try {
        const { data, error } = await sb
            .from("movimientos")
            .select("*")
            .order("fecha", { ascending: false })
            .order("created_at", { ascending: false });

        if (error) {
            showLedgerMessage("Error cargando movimientos: " + error.message, true);
            return;
        }

        movimientos = data || [];
        renderPublic();
        renderAdminList();
    } catch (err) {
        showLedgerMessage("No se pudo conectar con Supabase: " + err.message, true);
    }
}

function renderPublic() {
  let ingresos = 0;
  let egresos = 0;
  const ingresosPorCategoria = {};
  const egresosPorCategoria = {};

  for (const m of movimientos) {
    const val = Number(m.monto || 0);
    const cat = m.categoria || "General";
    if (m.tipo === "ingreso") {
      ingresos += val;
      ingresosPorCategoria[cat] = (ingresosPorCategoria[cat] || 0) + val;
    } else {
      egresos += val;
      egresosPorCategoria[cat] = (egresosPorCategoria[cat] || 0) + val;
    }
  }

  document.getElementById("kpi-ingresos").textContent = fmtBs(ingresos);
  document.getElementById("kpi-egresos").textContent = fmtBs(egresos);
  document.getElementById("kpi-saldo").textContent = fmtBs(ingresos - egresos);

  renderFlowCharts({
    tipo: "ingreso",
    total: ingresos,
    porCategoria: ingresosPorCategoria,
    emptyId: "ingresos-empty",
    gridId: "charts-ingresos-grid",
    pillId: "ingresos-total-pill",
    catCanvasId: "chart-ing-categorias",
    mesCanvasId: "chart-ing-meses",
    catKey: "ingCat",
    mesKey: "ingMes",
    colors: CHART_COLORS_IN,
    barColor: "#1a7f52",
    barLabel: "Ingresos"
  });

  renderFlowCharts({
    tipo: "egreso",
    total: egresos,
    porCategoria: egresosPorCategoria,
    emptyId: "egresos-empty",
    gridId: "charts-egresos-grid",
    pillId: "egresos-total-pill",
    catCanvasId: "chart-egr-categorias",
    mesCanvasId: "chart-egr-meses",
    catKey: "egrCat",
    mesKey: "egrMes",
    colors: CHART_COLORS_OUT,
    barColor: "#1f3a70",
    barLabel: "Egresos"
  });

  applyFilters();
}

function applyFilters() {
    const q = document.getElementById("filter-search").value.trim().toLowerCase();
    const tipo = document.getElementById("filter-tipo").value;
    const desde = document.getElementById("filter-desde").value;
    const hasta = document.getElementById("filter-hasta").value;

    const filtered = movimientos.filter((m) => {
        if (tipo !== "todos" && m.tipo !== tipo) return false;
        if (desde && m.fecha < desde) return false;
        if (hasta && m.fecha > hasta) return false;
        if (q) {
            const hay = `${m.concepto} ${m.categoria} ${m.referencia || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    document.getElementById("mov-count").textContent = `${filtered.length} registro${filtered.length === 1 ? "" : "s"}`;

    if (!filtered.length) {
        showLedgerMessage("No hay movimientos que coincidan con los filtros.");
        return;
    }

    const ul = document.getElementById("movimientos-list");
    ul.innerHTML = filtered
        .map((m) => {
            const isInc = m.tipo === "ingreso";
            return `
        <li class="mov-row">
          <div class="mov-left">
            <div class="mov-icon ${isInc ? "in" : "out"}">${isInc ? "↙" : "↗"}</div>
            <div class="mov-text">
              <p class="mov-title">${esc(m.concepto)}</p>
              <div class="mov-meta">
                <span>${esc(m.fecha)}</span>
                <span class="tag">${esc(m.categoria)}</span>
                ${m.referencia ? `<span>Ref: ${esc(m.referencia)}</span>` : ""}
                ${m.soporte_url ? `<a href="${esc(m.soporte_url)}" target="_blank" rel="noopener" class="soporte-link">Ver soporte</a>` : ""}
              </div>
            </div>
          </div>
          <span class="mov-amount tabular ${isInc ? "in" : "out"}">
            ${isInc ? "+" : "−"} ${fmtBs(m.monto)}
          </span>
        </li>`;
        })
        .join("");
}

// ====== AUTH & ADMIN ======
function renderAdminState() {
    const logged = Boolean(currentUser);
    document.getElementById("admin-login-box").classList.toggle("hidden", logged);
    document.getElementById("admin-panel").classList.toggle("hidden", !logged);
    document.getElementById("nav-admin-label").textContent = logged ? "Panel Admin" : "Administración";
    if (logged) {
        document.getElementById("admin-user-email").textContent = currentUser.email;
    }
}

document.getElementById("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("login-error");
    errEl.classList.add("hidden");

    if (!sb) {
        errEl.textContent = "Configura SUPABASE_URL y SUPABASE_ANON_KEY en app.js primero.";
        errEl.classList.remove("hidden");
        return;
    }

    const { data, error } = await sb.auth.signInWithPassword({
        email: document.getElementById("login-email").value.trim(),
        password: document.getElementById("login-password").value
    });

    if (error) {
        errEl.textContent = "Credenciales inválidas: " + error.message;
        errEl.classList.remove("hidden");
        return;
    }

    currentUser = data.user;
    renderAdminState();
});

document.getElementById("btn-logout").addEventListener("click", async () => {
    if (sb) await sb.auth.signOut();
    currentUser = null;
    renderAdminState();
});

function renderAdminList() {
    const list = document.getElementById("admin-movimientos-list");
    if (!movimientos.length) {
        list.innerHTML = `<p class="status-msg">Sin registros aún.</p>`;
        return;
    }

    list.innerHTML = movimientos
        .map(
            (m) => `
        <div class="admin-row">
          <div class="admin-row-info">
            <strong>${esc(m.concepto)}</strong>
            <span class="status-msg">${esc(m.fecha)} · ${esc(m.tipo)} · ${esc(m.categoria)} · ${fmtBs(m.monto)}</span>
          </div>
          <div class="admin-row-btns">
            <button type="button" class="btn btn-ghost btn-sm btn-edit" data-id="${m.id}">Editar</button>
            <button type="button" class="btn btn-danger btn-sm btn-del" data-id="${m.id}">Borrar</button>
          </div>
        </div>`
        )
        .join("");

    list.querySelectorAll(".btn-edit").forEach((btn) => {
        btn.addEventListener("click", () => editMov(btn.dataset.id));
    });
    list.querySelectorAll(".btn-del").forEach((btn) => {
        btn.addEventListener("click", () => deleteMov(btn.dataset.id));
    });
}

function editMov(id) {
    const m = movimientos.find((x) => x.id === id);
    if (!m) return;
    document.getElementById("mov-id").value = m.id;
    document.getElementById("mov-fecha").value = m.fecha;
    document.getElementById("mov-tipo").value = m.tipo;
    document.getElementById("mov-concepto").value = m.concepto;
    document.getElementById("mov-categoria").value = m.categoria;
    document.getElementById("mov-monto").value = m.monto;
    document.getElementById("mov-referencia").value = m.referencia || "";
    document.getElementById("btn-save-mov").textContent = "Actualizar movimiento";
    document.getElementById("btn-cancel-edit").classList.remove("hidden");
}

async function deleteMov(id) {
    if (!sb || !confirm("¿Eliminar este movimiento?")) return;
    const { error } = await sb.from("movimientos").delete().eq("id", id);
    if (error) {
        alert("Error al borrar: " + error.message);
        return;
    }
    await loadMovimientos();
}

function resetMovForm() {
    document.getElementById("form-movimiento").reset();
    document.getElementById("mov-id").value = "";
    document.getElementById("mov-fecha").valueAsDate = new Date();
    document.getElementById("btn-save-mov").textContent = "Guardar movimiento";
    document.getElementById("btn-cancel-edit").classList.add("hidden");
}

document.getElementById("btn-cancel-edit").addEventListener("click", resetMovForm);

document.getElementById("form-movimiento").addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = document.getElementById("mov-status");
    if (!sb) {
        status.textContent = "Supabase no está configurado en app.js.";
        return;
    }

    status.textContent = "Guardando…";
    let soporte_url = undefined;
    const fileInput = document.getElementById("mov-file");

    if (fileInput.files.length > 0) {
        const file = fileInput.files[0];
        const path = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error: upErr } = await sb.storage.from("soportes").upload(path, file);
        if (upErr) {
            status.textContent = "Error subiendo soporte: " + upErr.message;
            return;
        }
        const { data: pub } = sb.storage.from("soportes").getPublicUrl(path);
        soporte_url = pub.publicUrl;
    }

    const payload = {
        fecha: document.getElementById("mov-fecha").value,
        tipo: document.getElementById("mov-tipo").value,
        concepto: document.getElementById("mov-concepto").value.trim(),
        categoria: document.getElementById("mov-categoria").value.trim(),
        monto: Number(document.getElementById("mov-monto").value),
        referencia: document.getElementById("mov-referencia").value.trim() || null
    };
    if (soporte_url) payload.soporte_url = soporte_url;

    const id = document.getElementById("mov-id").value;
    const { error } = id
        ? await sb.from("movimientos").update(payload).eq("id", id)
        : await sb.from("movimientos").insert(payload);

    if (error) {
        status.textContent = "Error: " + error.message;
        return;
    }

    status.textContent = "Guardado ✓";
    resetMovForm();
    await loadMovimientos();
});

// ====== INICIALIZACIÓN ======
["filter-search", "filter-tipo", "filter-desde", "filter-hasta"].forEach((id) => {
    document.getElementById(id).addEventListener("input", applyFilters);
    document.getElementById(id).addEventListener("change", applyFilters);
});
document.getElementById("mov-fecha").valueAsDate = new Date();
renderPagoMovil();
syncRoute();

(async () => {
    try {
        if (sb) {
            const { data: { session } } = await sb.auth.getSession();
            currentUser = session?.user || null;
            renderAdminState();
        }
        await loadMovimientos();
    } catch (err) {
        showLedgerMessage("Error al inicializar: " + err.message, true);
    }
})();

const charts = {
    ingCat: null,
    ingMes: null,
    egrCat: null,
    egrMes: null
};

const CHART_COLORS_IN = [
    "#1a7f52", // green
    "#3b8c88", // teal
    "#6ea3d4", // sky
    "#e4b138", // gold
    "#1f3a70", // navy
    "#5a9a5e"  // sage
];

const CHART_COLORS_OUT = [
    "#1f3a70", // navy
    "#e4b138", // gold
    "#6ea3d4", // sky
    "#b93d2d", // coral
    "#7b61a6", // plum
    "#3b8c88"  // teal
];

function renderFlowCharts({
    tipo,
    total,
    porCategoria,
    emptyId,
    gridId,
    pillId,
    catCanvasId,
    mesCanvasId,
    catKey,
    mesKey,
    colors,
    barColor,
    barLabel
}) {
    const emptyEl = document.getElementById(emptyId);
    const gridEl = document.getElementById(gridId);
    const pillEl = document.getElementById(pillId);

    const cats = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
    pillEl.textContent = total > 0 ? fmtBs(total) : "";

    if (!cats.length || !window.Chart) {
        emptyEl.classList.remove("hidden");
        gridEl.classList.add("hidden");
        if (charts[catKey]) { charts[catKey].destroy(); charts[catKey] = null; }
        if (charts[mesKey]) { charts[mesKey].destroy(); charts[mesKey] = null; }
        return;
    }

    emptyEl.classList.add("hidden");
    gridEl.classList.remove("hidden");

    // 1. Dona por categoría
    if (charts[catKey]) charts[catKey].destroy();
    charts[catKey] = new Chart(document.getElementById(catCanvasId), {
        type: "doughnut",
        data: {
            labels: cats.map(([cat]) => cat),
            datasets: [{
                data: cats.map(([, val]) => val),
                backgroundColor: cats.map((_, i) => colors[i % colors.length]),
                borderWidth: 2,
                borderColor: "#fcfcfa"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "62%",
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { boxWidth: 10, font: { family: "Plus Jakarta Sans", size: 11 } }
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => {
                            const val = Number(ctx.raw || 0);
                            const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                            return ` ${fmtBs(val)} (${pct}%)`;
                        }
                    }
                }
            }
        }
    });

    // 2. Barras por mes (YYYY-MM)
    const porMes = {};
    for (const m of movimientos) {
        if (m.tipo !== tipo || !m.fecha) continue;
        const mes = m.fecha.slice(0, 7);
        porMes[mes] = (porMes[mes] || 0) + Number(m.monto || 0);
    }
    const meses = Object.entries(porMes).sort((a, b) => a[0].localeCompare(b[0]));

    if (charts[mesKey]) charts[mesKey].destroy();
    charts[mesKey] = new Chart(document.getElementById(mesCanvasId), {
        type: "bar",
        data: {
            labels: meses.map(([mes]) => mes),
            datasets: [{
                label: barLabel,
                data: meses.map(([, val]) => val),
                backgroundColor: barColor,
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` ${fmtBs(ctx.raw)}`
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { font: { size: 10 } },
                    grid: { color: "#e2dfd5" }
                },
                x: {
                    ticks: { font: { size: 10 } },
                    grid: { display: false }
                }
            }
        }
    });
}
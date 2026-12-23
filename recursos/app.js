// ====== DATOS CONSTANTES DE PAGO MÓVIL ======
const PAGO_MOVIL = [
    { label: "Banco", value: "Banco de Venezuela (0102)" },
    { label: "Teléfono", value: "0424-5754821" },
    { label: "Cédula / RIF", value: "V-31835880" },
    { label: "Titular", value: "Secretaría de Finanzas del CEDCEE" }
];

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
let divisas = [];
let currentUser = null;
let currentUsername = localStorage.getItem("cedcee_username") || "";

function setCurrentUser(user) {
    currentUser = user || null;
    if (currentUser) {
        currentUsername =
            currentUser.user_metadata?.username ||
            currentUser.user_metadata?.full_name ||
            (currentUser.email ? currentUser.email.split("@")[0] : "");
        localStorage.setItem("cedcee_username", currentUsername);
    } else {
        currentUsername = "";
        localStorage.removeItem("cedcee_username");
    }
}

const charts = {
    ingCat: null,
    ingMes: null,
    egrCat: null,
    egrMes: null,
    fxLine: null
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

// ====== UTILIDADES ======
const fmtBs = (n) =>
    "Bs. " +
    Number(n || 0).toLocaleString("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

const fmtUsd = (n) =>
    "$ " +
    Number(n || 0).toLocaleString("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4
    });

const fmtTasa = (n) =>
    Number(n || 0).toLocaleString("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4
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

// ====== CARGA DE DATOS ======
async function loadMovimientos() {
    if (!sb) {
        showLedgerMessage(
            "Configura SUPABASE_URL y SUPABASE_ANON_KEY en app.js para cargar los movimientos.",
            true
        );
        document.getElementById("mov-count").textContent = "Sin conexión";
        document.getElementById("divisas-list").innerHTML =
            `<li class="empty-state is-error">Sin conexión con Supabase.</li>`;
        return;
    }

    try {
        const [{ data: movData, error: movErr }, { data: fxData, error: fxErr }] =
            await Promise.all([
                sb
                    .from("movimientos")
                    .select("*")
                    .order("fecha", { ascending: false })
                    .order("created_at", { ascending: false }),
                sb
                    .from("operaciones_divisas")
                    .select("*")
                    .order("fecha", { ascending: false })
                    .order("created_at", { ascending: false })
            ]);

        if (movErr) {
            showLedgerMessage("Error cargando movimientos: " + movErr.message, true);
            return;
        }

        if (fxErr) {
            document.getElementById("divisas-list").innerHTML =
                `<li class="empty-state is-error">Error cargando divisas: ${esc(fxErr.message)}</li>`;
        }

        movimientos = movData || [];
        divisas = fxData || [];
        renderPublic();
        renderAdminList();
        renderAdminDivisas();
    } catch (err) {
        showLedgerMessage("No se pudo conectar con Supabase: " + err.message, true);
    }
}

// ====== GRÁFICOS ======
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

function renderFxLineChart() {
    const box = document.getElementById("fx-chart-box");
    if (!box) return;

    if (!divisas.length || !window.Chart) {
        box.classList.add("hidden");
        if (charts.fxLine) { charts.fxLine.destroy(); charts.fxLine = null; }
        return;
    }

    box.classList.remove("hidden");

    const porFecha = {};
    for (const d of divisas) {
        if (!d.fecha) continue;
        const sign = d.tipo_operacion === "venta" ? -1 : 1;
        porFecha[d.fecha] = (porFecha[d.fecha] || 0) + sign * Number(d.monto_usd || 0);
    }
    const fechas = Object.keys(porFecha).sort((a, b) => a.localeCompare(b));

    let acumulado = 0;
    const serie = fechas.map((f) => {
        acumulado += porFecha[f];
        return Number(acumulado.toFixed(4));
    });

    if (charts.fxLine) charts.fxLine.destroy();
    charts.fxLine = new Chart(document.getElementById("chart-fx-acumulado"), {
        type: "line",
        data: {
            labels: fechas,
            datasets: [{
                label: "Reserva acumulada",
                data: serie,
                borderColor: "#1f3a70",
                backgroundColor: "rgba(31, 58, 112, 0.1)",
                fill: true,
                tension: 0.25,
                pointRadius: 4,
                pointBackgroundColor: "#e4b138",
                pointBorderColor: "#1f3a70",
                pointBorderWidth: 1.5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` ${fmtUsd(ctx.raw)}`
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

// ====== RENDER PÚBLICO ======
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

    // Compra resta Bs., Venta suma Bs.
    const totalBsDivisas = divisas.reduce((acc, d) => {
        const sign = d.tipo_operacion === "venta" ? -1 : 1;
        return acc + sign * Number(d.monto_bs || 0);
    }, 0);

    document.getElementById("kpi-ingresos").textContent = fmtBs(ingresos);
    document.getElementById("kpi-egresos").textContent = fmtBs(egresos);
    document.getElementById("kpi-saldo").textContent = fmtBs(ingresos - egresos - totalBsDivisas);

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

    renderDivisas();
    applyFilters();
}

function applyFilters() {
    const q = document.getElementById("filter-search").value.trim().toLowerCase();
    const tipo = document.getElementById("filter-tipo").value;
    const desde = document.getElementById("filter-desde").value;
    const hasta = document.getElementById("filter-hasta").value;

    const combined = [
        ...movimientos.map((m) => ({
            ...m,
            ledgerType: m.tipo
        })),
        ...divisas.map((d) => {
            const isVenta = d.tipo_operacion === "venta";
            return {
                id: d.id,
                fecha: d.fecha,
                created_at: d.created_at || "",
                ledgerType: isVenta ? "venta" : "compra",
                concepto: d.concepto,
                categoria: isVenta ? "Venta" : "Compra",
                instrumento: d.instrumento,
                tasa: d.tasa,
                monto_bs: d.monto_bs,
                monto_usd: d.monto_usd,
                comision_usd: d.comision_usd,
                referencia: d.referencia,
                soporte_url: d.soporte_url
            };
        })
    ].sort((a, b) => {
        const byDate = (b.fecha || "").localeCompare(a.fecha || "");
        if (byDate !== 0) return byDate;
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });

    const filtered = combined.filter((item) => {
        if (tipo !== "todos" && item.ledgerType !== tipo) return false;
        if (desde && item.fecha < desde) return false;
        if (hasta && item.fecha > hasta) return false;
        if (q) {
            const hay = `${item.concepto} ${item.categoria} ${item.instrumento || ""} ${item.referencia || ""}`.toLowerCase();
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
        .map((item) => {
            if (item.ledgerType === "compra" || item.ledgerType === "venta") {
                const isVenta = item.ledgerType === "venta";
                const isUsdt = item.instrumento === "USDT";
                return `
          <li class="mov-row">
            <div class="mov-left">
              <div class="mov-icon fx">${isVenta ? "↙$" : "$"}</div>
              <div class="mov-text">
                <p class="mov-title">${esc(item.concepto)}</p>
                <div class="mov-meta">
                  <span>${esc(item.fecha)}</span>
                  <span class="tag">${isVenta ? "Venta" : "Compra"}</span>
                  <span class="tag ${isUsdt ? "tag-usdt" : "tag-cash"}">${esc(item.instrumento)}</span>
                  <span class="tabular">Tasa: ${fmtTasa(item.tasa)} Bs./$</span>
                  ${Number(item.comision_usd) > 0 ? `<span class="tabular">Comisión: ${fmtUsd(item.comision_usd)}</span>` : ""}
                  ${item.referencia ? `<span>Ref: ${esc(item.referencia)}</span>` : ""}
                  ${item.soporte_url ? `<a href="${esc(item.soporte_url)}" target="_blank" rel="noopener" class="soporte-link">Ver soporte</a>` : ""}
                </div>
              </div>
            </div>
            <div class="mov-amount-wrap">
              <span class="mov-amount tabular fx">${isVenta ? "− " : "+ "}${fmtUsd(item.monto_usd)}</span>
              <span class="fx-sub-bs tabular">${isVenta ? "+ " : "− "}${fmtBs(item.monto_bs)}</span>
            </div>
          </li>`;
            }

            const isInc = item.ledgerType === "ingreso";
            return `
        <li class="mov-row">
          <div class="mov-left">
            <div class="mov-icon ${isInc ? "in" : "out"}">${isInc ? "↙" : "↗"}</div>
            <div class="mov-text">
              <p class="mov-title">${esc(item.concepto)}</p>
              <div class="mov-meta">
                <span>${esc(item.fecha)}</span>
                <span class="tag">${esc(item.categoria)}</span>
                ${item.referencia ? `<span>Ref: ${esc(item.referencia)}</span>` : ""}
                ${item.soporte_url ? `<a href="${esc(item.soporte_url)}" target="_blank" rel="noopener" class="soporte-link">Ver soporte</a>` : ""}
              </div>
            </div>
          </div>
          <span class="mov-amount tabular ${isInc ? "in" : "out"}">
            ${isInc ? "+" : "−"} ${fmtBs(item.monto)}
          </span>
        </li>`;
        })
        .join("");
}

function renderDivisas() {
    let totalUsd = 0;
    let totalUsdt = 0;
    let totalCash = 0;

    for (const d of divisas) {
        const sign = d.tipo_operacion === "venta" ? -1 : 1;
        const usd = sign * Number(d.monto_usd || 0);
        totalUsd += usd;
        if (d.instrumento === "USDT") totalUsdt += usd;
        else totalCash += usd;
    }

    document.getElementById("kpi-usd").textContent = fmtUsd(totalUsd);
    document.getElementById("kpi-usd-split").textContent =
        `USDT: ${fmtUsd(totalUsdt)} · Efectivo: ${fmtUsd(totalCash)}`;
    document.getElementById("fx-total-usd").textContent = fmtUsd(totalUsd);
    document.getElementById("fx-total-usdt").textContent = fmtUsd(totalUsdt);
    document.getElementById("fx-total-cash").textContent = fmtUsd(totalCash);
    document.getElementById("divisas-count").textContent =
        `${divisas.length} operación${divisas.length === 1 ? "" : "es"}`;

    const ul = document.getElementById("divisas-list");
    if (!divisas.length) {
        ul.innerHTML = `<li class="empty-state">Aún no hay operaciones de divisas registradas.</li>`;
        renderFxLineChart();
        return;
    }

    ul.innerHTML = divisas
        .map((d) => {
            const isVenta = d.tipo_operacion === "venta";
            const isUsdt = d.instrumento === "USDT";
            return `
        <li class="mov-row">
          <div class="mov-left">
            <div class="mov-icon fx">${isVenta ? "↙$" : "$"}</div>
            <div class="mov-text">
              <p class="mov-title">${esc(d.concepto)}</p>
              <div class="mov-meta">
                <span>${esc(d.fecha)}</span>
                <span class="tag">${isVenta ? "Venta" : "Compra"}</span>
                <span class="tag ${isUsdt ? "tag-usdt" : "tag-cash"}">${esc(d.instrumento)}</span>
                <span class="tabular">Tasa: ${fmtTasa(d.tasa)} Bs./$</span>
                ${Number(d.comision_usd) > 0 ? `<span class="tabular">Comisión: ${fmtUsd(d.comision_usd)}</span>` : ""}
                ${d.referencia ? `<span>Ref: ${esc(d.referencia)}</span>` : ""}
                ${d.soporte_url ? `<a href="${esc(d.soporte_url)}" target="_blank" rel="noopener" class="soporte-link">Ver soporte</a>` : ""}
              </div>
            </div>
          </div>
          <div class="mov-amount-wrap">
            <span class="mov-amount tabular fx">${isVenta ? "− " : "+ "}${fmtUsd(d.monto_usd)}</span>
            <span class="fx-sub-bs tabular">${isVenta ? "+ " : "− "}${fmtBs(d.monto_bs)}</span>
          </div>
        </li>`;
        })
        .join("");

    renderFxLineChart();
}

// ====== AUTH & ADMIN ======
function renderAdminState() {
    const logged = Boolean(currentUser);
    document.getElementById("admin-login-box").classList.toggle("hidden", logged);
    document.getElementById("admin-panel").classList.toggle("hidden", !logged);
    document.getElementById("nav-admin-label").textContent = logged ? "Panel Admin" : "Administración";
    if (logged) {
        document.getElementById("admin-user-email").textContent =
            currentUsername ? `${currentUsername} (${currentUser.email})` : currentUser.email;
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

    setCurrentUser(data.user);
    renderAdminState();
});

document.getElementById("btn-logout").addEventListener("click", async () => {
    if (sb) await sb.auth.signOut();
    setCurrentUser(null);
    renderAdminState();
});

// ====== ADMIN: MOVIMIENTOS ======
function renderAdminList() {
    const list = document.getElementById("admin-movimientos-list");
    if (!list) return;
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
            <span class="status-msg">${esc(m.fecha)} · ${esc(m.tipo)} · ${esc(m.categoria)} · ${fmtBs(m.monto)}${m.registrado_por ? ` · Por: ${esc(m.registrado_por)}` : ""}</span>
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
    if (!id && (currentUsername || currentUser?.email)) {
        payload.registrado_por = currentUsername || currentUser.email;
    }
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

// ====== ADMIN: DIVISAS ======
function renderAdminDivisas() {
    const list = document.getElementById("admin-divisas-list");
    if (!list) return;
    if (!divisas.length) {
        list.innerHTML = `<p class="status-msg">Sin operaciones en divisas aún.</p>`;
        return;
    }

    list.innerHTML = divisas
        .map((d) => {
            const opLabel = d.tipo_operacion === "venta" ? "Venta" : "Compra";
            const comText = Number(d.comision_usd) > 0 ? ` · Com. ${fmtUsd(d.comision_usd)}` : "";
            return `
        <div class="admin-row">
          <div class="admin-row-info">
            <strong>${esc(d.concepto)}</strong>
            <span class="status-msg">${esc(d.fecha)} · ${opLabel} · ${esc(d.instrumento)} · Tasa ${fmtTasa(d.tasa)} · ${fmtUsd(d.monto_usd)} (${fmtBs(d.monto_bs)})${comText}${d.registrado_por ? ` · Por: ${esc(d.registrado_por)}` : ""}</span>
          </div>
          <div class="admin-row-btns">
            <button type="button" class="btn btn-ghost btn-sm btn-fx-edit" data-id="${d.id}">Editar</button>
            <button type="button" class="btn btn-danger btn-sm btn-fx-del" data-id="${d.id}">Borrar</button>
          </div>
        </div>`;
        })
        .join("");

    list.querySelectorAll(".btn-fx-edit").forEach((btn) => {
        btn.addEventListener("click", () => editDivisa(btn.dataset.id));
    });
    list.querySelectorAll(".btn-fx-del").forEach((btn) => {
        btn.addEventListener("click", () => deleteDivisa(btn.dataset.id));
    });
}

function editDivisa(id) {
    const d = divisas.find((x) => x.id === id);
    if (!d) return;
    document.getElementById("fx-id").value = d.id;
    document.getElementById("fx-fecha").value = d.fecha;
    document.getElementById("fx-tipo").value = d.tipo_operacion === "venta" ? "venta" : "compra";
    document.getElementById("fx-instrumento").value = d.instrumento;
    document.getElementById("fx-concepto").value = d.concepto;
    document.getElementById("fx-tasa").value = d.tasa;
    document.getElementById("fx-bs").value = d.monto_bs;
    document.getElementById("fx-usd").value = d.monto_usd;
    const comEl = document.getElementById("fx-comision");
    if (comEl) comEl.value = d.comision_usd || 0;
    document.getElementById("fx-referencia").value = d.referencia || "";
    document.getElementById("btn-save-fx").textContent = "Actualizar operación";
    document.getElementById("btn-cancel-fx").classList.remove("hidden");
}

async function deleteDivisa(id) {
    if (!sb || !confirm("¿Eliminar esta operación en divisas?")) return;
    const { error } = await sb.from("operaciones_divisas").delete().eq("id", id);
    if (error) {
        alert("Error al borrar: " + error.message);
        return;
    }
    await loadMovimientos();
}

function resetFxForm() {
    document.getElementById("form-divisa").reset();
    document.getElementById("fx-id").value = "";
    document.getElementById("fx-fecha").valueAsDate = new Date();
    document.getElementById("fx-tipo").value = "compra";
    const comEl = document.getElementById("fx-comision");
    if (comEl) comEl.value = "0";
    document.getElementById("btn-save-fx").textContent = "Guardar operación";
    document.getElementById("btn-cancel-fx").classList.add("hidden");
}

// ====== CÁLCULO AUTOMÁTICO DIVISAS ======
function parseNum(id) {
    const el = document.getElementById(id);
    if (!el) return 0;
    const raw = String(el.value || "").trim().replace(",", ".");
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
}

function recalcFxFromBs() {
    const tasa = parseNum("fx-tasa");
    const bs = parseNum("fx-bs");
    const com = parseNum("fx-comision");
    const tipo = document.getElementById("fx-tipo")?.value || "compra";
    const usdEl = document.getElementById("fx-usd");
    if (!usdEl) return;

    if (tasa > 0 && bs > 0) {
        const usd = tipo === "venta" ? bs / tasa + com : bs / tasa - com;
        usdEl.value = Math.max(0, usd).toFixed(4);
    }
}

function recalcFxFromUsd() {
    const tasa = parseNum("fx-tasa");
    const usd = parseNum("fx-usd");
    const com = parseNum("fx-comision");
    const tipo = document.getElementById("fx-tipo")?.value || "compra";
    const bsEl = document.getElementById("fx-bs");
    if (!bsEl) return;

    if (tasa > 0 && usd >= 0) {
        const netUsd = tipo === "venta" ? Math.max(0, usd - com) : usd + com;
        bsEl.value = (netUsd * tasa).toFixed(2);
    }
}

["fx-bs", "fx-tasa", "fx-comision", "fx-tipo"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", recalcFxFromBs);
    el.addEventListener("change", recalcFxFromBs);
});

const fxUsdEl = document.getElementById("fx-usd");
if (fxUsdEl) {
    fxUsdEl.addEventListener("input", recalcFxFromUsd);
    fxUsdEl.addEventListener("change", recalcFxFromUsd);
}

document.getElementById("btn-cancel-fx").addEventListener("click", resetFxForm);

document.getElementById("form-divisa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = document.getElementById("fx-status");
    if (!sb) {
        status.textContent = "Supabase no está configurado en app.js.";
        return;
    }

    status.textContent = "Guardando…";
    let soporte_url = undefined;
    const fileInput = document.getElementById("fx-file");

    if (fileInput.files.length > 0) {
        const file = fileInput.files[0];
        const path = `divisas/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error: upErr } = await sb.storage.from("soportes").upload(path, file);
        if (upErr) {
            status.textContent = "Error subiendo soporte: " + upErr.message;
            return;
        }
        const { data: pub } = sb.storage.from("soportes").getPublicUrl(path);
        soporte_url = pub.publicUrl;
    }

    const payload = {
        fecha: document.getElementById("fx-fecha").value,
        tipo_operacion: document.getElementById("fx-tipo").value,
        instrumento: document.getElementById("fx-instrumento").value,
        concepto: document.getElementById("fx-concepto").value.trim(),
        tasa: parseNum("fx-tasa"),
        monto_bs: parseNum("fx-bs"),
        monto_usd: parseNum("fx-usd"),
        comision_usd: parseNum("fx-comision"),
        referencia: document.getElementById("fx-referencia").value.trim() || null
    };
    if (soporte_url) payload.soporte_url = soporte_url;

    const id = document.getElementById("fx-id").value;
    if (!id && (currentUsername || currentUser?.email)) {
        payload.registrado_por = currentUsername || currentUser.email;
    }
    const { error } = id
        ? await sb.from("operaciones_divisas").update(payload).eq("id", id)
        : await sb.from("operaciones_divisas").insert(payload);

    if (error) {
        status.textContent = "Error: " + error.message;
        return;
    }

    status.textContent = "Guardado ✓";
    resetFxForm();
    await loadMovimientos();
});

// ====== INICIALIZACIÓN ======
["filter-search", "filter-tipo", "filter-desde", "filter-hasta"].forEach((id) => {
    document.getElementById(id).addEventListener("input", applyFilters);
    document.getElementById(id).addEventListener("change", applyFilters);
});

document.getElementById("mov-fecha").valueAsDate = new Date();
document.getElementById("fx-fecha").valueAsDate = new Date();
renderPagoMovil();
syncRoute();

(async () => {
    try {
        if (sb) {
            const { data: { session } } = await sb.auth.getSession();
            setCurrentUser(session?.user || null);
            renderAdminState();
        }
        await loadMovimientos();
    } catch (err) {
        showLedgerMessage("Error al inicializar: " + err.message, true);
    }
})();

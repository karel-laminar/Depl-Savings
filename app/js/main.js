// Start-up and clicks. The figures are in the page (data.js, built from the calculated weeks); Jira is read on load
// and on Refresh, through the viewer's own connector. The one write: a line's "Include savings" (Save in its panel).
import { DATA } from "./data.js";
import { viewModel } from "./model.js";
import { pageHtml } from "./render.js";
import { connect, loadLineTasks, saveIncludeSavings, jiraErrorText } from "./jira.js";
import { initTheme } from "../shared/theme.js";

const KEY = "abi-savings.ui";
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
const last = DATA.weeks.at(-1)?.start ?? null;
const ui = {
  week: DATA.weeks.some((w) => w.start === saved.week) ? saved.week : last,
  filter: ["all", "counted", "not", "savings"].includes(saved.filter) ? saved.filter : "all",
  open: null,
  jira: { phase: "off", tasks: [], error: null, at: null },
};
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ week: ui.week, filter: ui.filter })); } catch { /* blocked */ } };

const app = document.getElementById("app");
function render() {
  if (!ui.week) { app.innerHTML = `<p class="banner">No week has been built yet: run <code>node tools/build.mjs</code>.</p>`; return; }
  const vm = viewModel(DATA, ui.week, ui.jira);
  const i = DATA.weeks.findIndex((w) => w.start === ui.week);
  ui.prev = i > 0 ? viewModel(DATA, DATA.weeks[i - 1].start, ui.jira).totals : null;
  const y = window.scrollY;
  app.innerHTML = pageHtml(vm, ui);
  window.scrollTo(0, y);
}

app.addEventListener("click", (e) => {
  const t = e.target.closest("[data-week],[data-filter],[data-open],[data-act]");
  if (!t) return;
  if (t.dataset.week) { ui.week = t.dataset.week; keep(); }
  else if (t.dataset.filter) { ui.filter = t.dataset.filter; keep(); }
  else if (t.dataset.open) ui.open = ui.open === t.dataset.open ? null : t.dataset.open;
  else if (t.dataset.act === "close") ui.open = null;
  else if (t.dataset.act === "refresh") { readJira(); return; }
  else if (t.dataset.act === "save-inc") { saveInc(t.dataset.key); return; }
  render();
  if (t.dataset.open && ui.open) document.querySelector(".panel")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
// The checkbox enables the date (a date only goes with a tick).
app.addEventListener("change", (e) => {
  if (!e.target.matches("[data-inc-done]")) return;
  const date = e.target.closest(".inc")?.querySelector("[data-inc-on]");
  if (date) date.disabled = !e.target.checked;
});

async function saveInc(key) {
  const box = app.querySelector(`.inc[data-inc-for="${CSS.escape(key)}"]`);
  if (!box) return;
  const done = box.querySelector("[data-inc-done]").checked, on = box.querySelector("[data-inc-on]").value || null;
  ui.saving = { key, phase: "saving" }; render();
  try {
    const next = await saveIncludeSavings(key, { done, on });
    const task = ui.jira.tasks.find((x) => x.key === key);
    if (task) task.savings = next; // what Jira now holds
    ui.saving = { key, phase: "saved" };
  } catch (err) {
    ui.saving = { key, phase: "error", error: jiraErrorText(err) || err?.message || String(err) };
  }
  render();
}

document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ui.open) { ui.open = null; render(); } });

async function readJira() {
  ui.jira = { ...ui.jira, phase: "loading", error: null };
  render();
  try {
    if (!(await connect())) { ui.jira = { phase: "off", tasks: [], error: null, at: null }; render(); return; }
    const tasks = await loadLineTasks();
    const now = new Date();
    ui.jira = { phase: "ready", tasks, error: null, at: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` };
  } catch (err) {
    ui.jira = { ...ui.jira, phase: "error", error: jiraErrorText(err) ?? err?.message ?? String(err) };
  }
  render();
}

initTheme();
render();
readJira();
window.__savings = { ui, DATA, render }; // for the browser test only

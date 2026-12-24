import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { runDesignChecks } from "../designChecks.js";
import { installFeatureStyles } from "../featureStyles.js";
import { BeforeAndAfterIcon, CloseIcon, PageReviewIcon, SuccessIcon, WarningIcon } from "../icons.jsx";
import { Button, IconButton, Notice } from "../ui/primitives.jsx";

const styles = `
  .tm-checks { width: min(440px, 100%); min-width: 0; overscroll-behavior: contain; overflow-wrap: anywhere; }
  .tm-checks .tm-you__header { padding: 12px 12px 0 16px; }
  .tm-checks .tm-you__header h2 { font-size: 15px; }
  .tm-checks .tm-you__header > svg { width: 18px; height: 18px; }
  .tm-checks .tm-you__header button svg { color: var(--tm-text-secondary); }
  .tm-checks .tm-you__body { grid-template-columns: minmax(0, 1fr); padding-top: 2px; }
  .tm-checks .tm-you__footer { flex-wrap: wrap; }
  .tm-checks button:focus-visible { outline: 2px solid var(--tm-focus); outline-offset: 2px; }
  .tm-checks__section { border-top: 1px solid var(--tm-line); padding-top: var(--tm-space-3); }
  .tm-checks__section h3 { margin: 0; display: flex; gap: 8px; align-items: center; font: 600 14px/20px var(--tm-font); }
  .tm-checks__section svg { width: 16px; height: 16px; color: var(--tm-lime); }
  .tm-checks__section .is-warning { color: var(--tm-orange-on-dark); }
  .tm-checks__section .is-empty { color: var(--tm-text-secondary); }
  .tm-checks__section p { margin: 4px 0 0 24px; color: var(--tm-text-secondary); }
  .tm-checks__section ul { list-style: none; margin: 10px 0 0; padding: 0; }
  .tm-checks__section li { display: grid; gap: 4px; padding: 8px 12px; background: var(--tm-surface); }
  .tm-checks__section li + li { border-top: 1px solid var(--tm-line); }
  .tm-checks__section li:first-child { border-radius: var(--tm-radius-button) var(--tm-radius-button) 0 0; }
  .tm-checks__section li:last-child { border-radius: 0 0 var(--tm-radius-button) var(--tm-radius-button); }
  .tm-checks__section li:only-child { border-radius: var(--tm-radius-button); }
  .tm-checks__section code { color: var(--tm-text-secondary); font: 400 12px/17px var(--tm-font-mono); }
  .tm-checks__section code strong { font-weight: 500; color: var(--tm-orange-on-dark); }
  .tm-checks__swatch { display: inline-block; width: 11px; height: 11px; margin-right: 5px; vertical-align: -1px; border-radius: 3px; box-shadow: inset 0 0 0 1px var(--tm-overlay-subtle); }
  @media (pointer: coarse) { .tm-checks button { min-height: 44px; min-width: 44px; } }
`;

const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function Value({ value }) {
  return <>
    {/^(?:rgba?\([\d., ]+\)|#[a-f\d]{3,8})$/i.test(value) &&
      <span aria-hidden="true" className="tm-checks__swatch" style={{ backgroundColor: value }} />}
    {value}
  </>;
}

function Results({ title, summary, findings, targets, empty }) {
  const labels = new Map(targets.map(target => [target.id, target.label || target.id]));
  return (
    <section className="tm-checks__section" aria-label={title}>
      <h3>
        {empty ? <BeforeAndAfterIcon className="is-empty" /> : findings.length
          ? <WarningIcon className="is-warning" /> : <SuccessIcon />}
        {title}
      </h3>
      <p>{summary}</p>
      {findings.length > 0 && <ul>
        {findings.map(({ id, property, expected, actual }) => (
          <li key={id + "/" + property}>
            <span>{labels.get(id)} · {property.replace(/[A-Z]/g, letter => " " + letter.toLowerCase())}</span>
            <code><Value value={expected} /> → <strong><Value value={actual} /></strong></code>
          </li>
        ))}
      </ul>}
    </section>
  );
}

export function DesignChecks({ config, projectKey, route, buildId, ignoredSelectors, memory, onClose }) {
  const dialog = useRef(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const temporary = !config.loadBaseline && !config.saveBaseline;
  const inspect = () => runDesignChecks({
    projectKey, route, buildId, ignoredSelectors, targets: config.targets, state: config.state,
    loadBaseline: temporary ? scope => memory.current?.get(JSON.stringify(scope)) : config.loadBaseline,
  });

  async function run() {
    dialog.current.focus();
    setBusy(true);
    setError("");
    setSaved(false);
    setConfirm(false);
    setReport(null);
    try {
      if (config.saveBaseline && !config.loadBaseline) throw new Error("Connect loadBaseline to read saved designs.");
      setReport(await inspect());
    } catch (reason) {
      setError(reason?.message || "The check couldn’t finish. Try again.");
    } finally { setBusy(false); }
  }

  useLayoutEffect(() => {
    installFeatureStyles(dialog.current.getRootNode(), styles);
  }, []);
  useEffect(() => { run(); }, []);

  async function save() {
    if (report.comparison === "compared" && !confirm) { setConfirm(true); return; }
    dialog.current.focus();
    setBusy(true);
    setError("");
    setConfirm(false);
    try {
      // Only approve what the reviewer saw, even if the host changed while the sheet was open.
      const current = await inspect();
      if (JSON.stringify(current) !== JSON.stringify(report)) {
        setReport(current);
        setError("The page or baseline changed. Review the new results before saving.");
        return;
      }
      if (!dialog.current) return;
      if (temporary) {
        memory.current ??= new Map();
        memory.current.set(JSON.stringify(current.snapshot.scope), current.snapshot);
      } else await config.saveBaseline(current.snapshot);
      setReport({ ...current, comparison: "compared", baselineBuildId: current.snapshot.buildId, changes: [] });
      setSaved(true);
    } catch {
      setError("Couldn’t save the baseline. Check storage access and try again.");
    } finally { setBusy(false); }
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (confirm) setConfirm(false);
      else onClose();
    }
    if (event.key !== "Tab") return;
    const buttons = dialog.current.querySelectorAll("button:enabled");
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && (event.target === first || event.target === dialog.current)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault(); first.focus();
    }
  }

  const scope = report?.snapshot.scope;
  const compared = report?.comparison === "compared";
  const canSave = report && (temporary || config.saveBaseline) && report.comparison !== "incompatible"
    && !report.violations.length && (!compared || report.changes.length > 0);
  const against = report?.baselineBuildId ? `build ${report.baselineBuildId}` : "the baseline";
  return (
    <div className="tm-sheet-layer" data-menu-open="true"
      onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="tm-you tm-checks" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="tm-checks-title"
        tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="tm-you__header">
          <PageReviewIcon /><h2 id="tm-checks-title">Design checks</h2>
          <IconButton icon={CloseIcon} label="Close design checks" onClick={onClose} />
        </header>
        <div className="tm-you__body" aria-live="polite">
          {report && <>
            <p className="tm-you__note">{count(config.targets.length, "element")} · {scope.width} × {scope.height} · {scope.scheme}
              {scope.state !== "default" && ` · ${scope.state}`}</p>
            <Results title="Design system" findings={report.violations} targets={config.targets}
              summary={report.violations.length
                ? `${count(report.violations.length, "issue")} · Expected → current`
                : `${count(report.checked, "rule")} passed.`} />
            <Results title="Regression test" findings={report.changes} targets={config.targets} empty={!compared}
              summary={report.comparison === "incompatible" ? "Can’t compare this baseline. Check the project, page, targets, state and viewport."
                : !compared ? "No baseline saved for this view."
                : report.changes.length ? `${count(report.changes.length, "change")} since ${against} · Before → current`
                : `Layout and styles match ${against}.`} />
            {report.violations.length > 0 && <p className="tm-you__note">Resolve the design issues before saving a baseline.</p>}
            {canSave && <p className="tm-you__note">{confirm ? "Replace the previous baseline with this layout and its styles?"
              : temporary ? "This baseline lasts until you reload the page." : "Save layout and styles for comparison across builds."}</p>}
            {saved && <Notice tone="done">Baseline saved.</Notice>}
          </>}
          {busy && <p role="status">{report ? "Saving baseline…" : "Checking layout and styles…"}</p>}
          {error && <Notice tone="problem">{error}</Notice>}
          <footer className="tm-you__footer">
            <Button variant="secondary" disabled={busy} onClick={confirm ? () => setConfirm(false) : run}>
              {confirm ? "Cancel" : "Run again"}
            </Button>
            {canSave && <Button disabled={busy} onClick={save}>
              {confirm ? "Confirm replacement" : compared ? "Replace baseline" : "Save baseline"}
            </Button>}
          </footer>
        </div>
      </section>
    </div>
  );
}

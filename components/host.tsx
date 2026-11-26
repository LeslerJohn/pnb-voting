"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ClipboardList, Images, ImagePlus, LockKeyhole, LogOut, Monitor, Pencil, Plus, Sailboat, ScanLine, Ticket, Trash2, Trophy, Unlock, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, type Confirmation } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Footer, Header, Portrait, Results, Status } from "@/components/shared";
import { api, categories, contestantsPerCategory, type Category, type Nominee, type Phase, type Snapshot, type StageView } from "@/lib/types";

const post = (data: object): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const nextPhase: Partial<Record<Phase, { phase: Phase; label: string; confirm: string }>> = {
  setup: { phase: "open", label: "Open voting", confirm: "Open voting? The nominee list will be locked for this event." },
  open: { phase: "closed", label: "Close voting", confirm: "Close voting? Guests will no longer be able to submit ballots." },
  closed: { phase: "open", label: "Reopen voting", confirm: "Reopen voting? Guests will be able to submit ballots again." },
};
const stageViews: { id: StageView; label: string; icon: typeof ScanLine }[] = [
  { id: "qr", label: "Voting QR", icon: ScanLine },
  { id: "nominees", label: "Nominees", icon: Images },
  { id: "race", label: "Vote race", icon: Sailboat },
  { id: "results", label: "Results", icon: Trophy },
];

function NomineeForm({ editing, nominees, onSave, onCancel, busy }: {
  editing: Nominee | null; nominees: Nominee[]; onSave: (data: FormData) => Promise<boolean>; onCancel: () => void; busy: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave(new FormData(event.currentTarget))) {
      form.current?.reset();
      setFile(null);
    }
  }

  return <form className="nominee-editor" ref={form} onSubmit={submit}>
    {editing && <input type="hidden" name="id" value={editing.id} />}
    <div className="editor-fields">
      <label>Nominee name<Input name="name" placeholder="e.g. Maria Santos" defaultValue={editing?.name} maxLength={100} required /></label>
      <label>Category<select name="category" defaultValue={editing?.category ?? categories.find(({ id }) => nominees.filter((nominee) => nominee.category === id).length < contestantsPerCategory)?.id}>
        {categories.map(({ id, label }) => <option key={id} value={id} disabled={id !== editing?.category && nominees.filter((nominee) => nominee.category === id).length >= contestantsPerCategory}>{label}</option>)}
      </select></label>
      <label><span><ImagePlus size={16} /> Portrait</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        <small>Optional. JPEG, PNG, WebP or AVIF, up to 4 MB.</small></label>
      {editing?.photo && <label className="remove-photo"><input name="removePhoto" type="checkbox" /> Remove current portrait</label>}
      <div className="form-actions">
        <Button type="submit" disabled={busy}>{editing ? <Pencil /> : <Plus />} {editing ? "Save nominee" : "Add nominee"}</Button>
        {editing && <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}><X /> Cancel</Button>}
      </div>
    </div>
    {(file && preview) || editing?.photo ? <img className="editor-preview" src={file && preview ? preview : editing?.photo ?? ""} alt="Portrait preview" /> : null}
  </form>;
}

export function Host() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [editing, setEditing] = useState<Nominee | null>(null);
  const [category, setCategory] = useState<Category>("female");
  const [count, setCount] = useState(300);
  const [codes, setCodes] = useState<string[]>([]);
  const [formVersion, setFormVersion] = useState(0);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const rosterReady = categories.every(({ id }) => data?.nominees.filter((nominee) => nominee.category === id).length === contestantsPerCategory);
  const codesRemaining = data?.codesRemaining ?? 1000;
  const maxBatch = Math.min(500, codesRemaining);
  const stageView = data?.stageView ?? "qr";
  const stageCategory = data?.stageCategory ?? "female";
  const canShowResults = data?.phase === "closed" || data?.phase === "revealed";
  const revealedAwards = data?.revealStarted ?? {};
  const resultsReady = data?.phase === "revealed" &&
    (Object.keys(revealedAwards).length === 0 || (!!revealedAwards.female && !!revealedAwards.male));

  const getState = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/host/state", { cache: "no-store", signal });
    if (response.status === 401) {
      setData(null);
      setSignedIn(false);
      return;
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Unable to load host controls.");
    setData(payload as Snapshot);
    setSignedIn(true);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getState(controller.signal).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [getState]);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (!document.hidden) getState(controller.signal).catch(() => { /* Retain the last snapshot during a brief outage. */ });
    }, 4500);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [signedIn, getState]);

  async function run(action: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await action();
      if (message) setInfo(message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The request failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function refreshAfterChange() {
    try { await getState(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Saved. Refresh to see the updated state."); }
  }

  function signIn(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api("host/login", post({ password }));
      setPassword("");
      await getState();
    });
  }

  async function save(form: FormData) {
    const saved = await run(async () => {
      await api("host/nominee", { method: "POST", body: form });
      const target = form.get("category");
      if (target === "female" || target === "male") setCategory(target);
      setEditing(null);
      setFormVersion((value) => value + 1);
      await refreshAfterChange();
    }, "Nominee saved.");
    return saved;
  }

  function remove(nominee: Nominee) {
    setConfirmation({ title: "Remove nominee", message: `Remove ${nominee.name} from the ballot?`, label: "Remove nominee", destructive: true, onConfirm: () => void run(async () => {
      const form = new FormData();
      form.set("id", nominee.id);
      form.set("action", "delete");
      await api("host/nominee", { method: "POST", body: form });
      if (editing?.id === nominee.id) setEditing(null);
      await refreshAfterChange();
    }, "Nominee removed.") });
  }

  function issue(event: FormEvent) {
    event.preventDefault();
    const generate = () => void run(async () => {
      const result = await api<{ codes: string[] }>("host/issue", post({ count: Math.min(count, maxBatch) }));
      setCodes(result.codes);
      await refreshAfterChange();
    }, "Attendee codes generated. Download this batch before leaving the page.");
    if (codes.length) {
      setConfirmation({ title: "Generate another batch", message: "Download your current batch first if you still need those codes.", label: "Generate new batch", onConfirm: generate });
    } else generate();
  }

  function download() {
    const url = URL.createObjectURL(new Blob(["Attendee code\r\n", codes.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `pnb-voting-codes-${Date.now()}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function phaseChange() {
    const next = data && nextPhase[data.phase];
    if (!next) return;
    setConfirmation({ title: next.label, message: next.confirm, label: next.label, onConfirm: () => void run(async () => {
      await api("host/phase", post({ phase: next.phase }));
      setEditing(null);
      await refreshAfterChange();
    }) });
  }

  function openProjector() {
    const width = window.screen.availWidth;
    const height = window.screen.availHeight;
    const projector = window.open("/stage", "pnb-projector", `popup=yes,width=${width},height=${height},left=0,top=0`);
    if (!projector) {
      setError("The projector window was blocked. Allow pop-ups for this site and try again.");
      return;
    }
    projector.focus();
  }

  function chooseStageView(view: StageView) {
    void run(async () => {
      await api("host/display", post({ view }));
      await refreshAfterChange();
    });
  }

  function chooseStageCategory(category: Category) {
    void run(async () => {
      await api("host/display", post({ category }));
      await refreshAfterChange();
    });
  }

  function showResults() {
    if (!data) return;
    const label = categories.find(({ id }) => id === stageCategory)?.label ?? "this award";
    const replay = data.phase === "revealed";
    setConfirmation({
      title: "Show results",
      message: `${replay ? "Replay" : "Play"} the ${label} sail race on the projector?${replay ? "" : " This makes the results final."}`,
      label: "Show results",
      onConfirm: () => void run(async () => {
        await api("host/reveal", post({ category: stageCategory }));
        await refreshAfterChange();
      }, "The sail race is playing on the projector."),
    });
  }

  function signOut() {
    const logout = () => void run(async () => { await api("host/logout", { method: "POST" }); setData(null); setCodes([]); setSignedIn(false); setEditing(null); });
    if (codes.length) {
      setConfirmation({ title: "Sign out", message: "Download your current batch first if you still need those attendee codes.", label: "Sign out", onConfirm: logout });
    } else logout();
  }

  return <div className="app-page host-page">
    <Header view="host" />
    <main className={`page-shell host-shell ${!data ? "host-entry" : ""}`}>
      <div className="host-heading"><div><p className="eyebrow">Tropical Runway</p><h1>Voting host</h1></div>{data && <Button variant="outline" disabled={busy} onClick={signOut}><LogOut /> Sign out</Button>}</div>
      {error && <p className="notice" role="alert">{error}</p>}
      {info && <p className="positive" role="status">{info}</p>}
      {loading ? <p className="empty-panel">Loading host controls…</p> : !signedIn || !data ?
        <form className="host-card sign-in" onSubmit={signIn}><LockKeyhole size={28} /><h2>Welcome, host</h2><p>Sign in to manage contestants and voting.</p><label>Host password
          <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label><Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button></form> : <div className="host-workspace">
        <section className="host-card phase-panel">
          <div><Status phase={data.phase} /><h2>Poll controls</h2><p>Open and close voting. Use the projector panel below to reveal the final sail race.</p>
            {data.phase === "setup" && <p className="field-hint">Add 5 contestants per category and issue attendee codes to open voting.</p>}
            {data.phase === "closed" && <p className="field-hint">Voting is closed. Reopen voting to accept more ballots, or choose an award and select Show results in the projector panel.</p>}
          </div>
          <div className="host-metrics"><span><Ticket /><strong>{data.issued ?? 0}</strong> codes issued</span><span><Users /><strong>{data.turnout ?? 0}</strong> ballots cast</span></div>
          {nextPhase[data.phase] && <Button size="lg" disabled={busy || (data.phase === "setup" && (!rosterReady || !data.issued))} onClick={phaseChange}>
            {data.phase === "closed" ? <Unlock /> : <LockKeyhole />}{nextPhase[data.phase]?.label}
          </Button>}
        </section>
        <section className="host-card projector-panel">
          <div className="section-heading"><div><h2>Projector</h2><p>Open the event screen, then choose what the audience sees. Every control stays on this host page.</p></div><Monitor size={22} /></div>
          <div className="projector-open">
            <Button size="lg" onClick={openProjector}><Monitor /> Show projector</Button>
            <p>Opens the event screen in its own window. Move it to the projector and press F11 for fullscreen.</p>
          </div>
          <div className="projector-view">
            <div className="category-switch" role="group" aria-label="Projector view">
              {stageViews.map(({ id, label, icon: Icon }) => <button key={id} type="button" disabled={busy || (id === "results" && !resultsReady)}
                aria-pressed={stageView === id} onClick={() => chooseStageView(id)}><Icon size={15} />{label}</button>)}
            </div>
            <div className="projector-category"><span>Award</span>
              <div className="category-switch" role="group" aria-label="Race award">
                {categories.map(({ id, label }) => <button key={id} type="button" disabled={busy} aria-pressed={stageCategory === id}
                  onClick={() => chooseStageCategory(id)}>{label}</button>)}
              </div>
            </div>
          </div>
          <div className="results-playback">
            <div><h3>Show results</h3><p>Play the selected award&apos;s sail race. Each sail counts up one vote at a time; the winner reaches the finish first, then the rest of the fleet catches up.</p></div>
            <Button size="lg" disabled={busy || !canShowResults} onClick={showResults}><Trophy /> Show results</Button>
            {!canShowResults && <p className="field-hint">Close voting before showing the results.</p>}
            {data.phase === "revealed" && !resultsReady && <p className="field-hint">Show the other award&apos;s results to unlock the portrait Results view.</p>}
          </div>
          {data.phase !== "revealed" && <div className="race-display-setting">
            <div><h3>Live vote counts</h3><p>Show running totals in the race view while voting is open. Leave this off to keep counts hidden until you show results.</p></div>
            <Button variant="outline" disabled={busy} aria-pressed={!!data.raceVisible} onClick={() => {
              if (data.raceVisible) {
                void run(async () => { await api("host/display", post({ visible: false })); await refreshAfterChange(); });
              } else setConfirmation({
                title: "Show live counts",
                message: "Nominee vote totals will become public on the projector during voting.",
                label: "Show live counts",
                onConfirm: () => void run(async () => { await api("host/display", post({ visible: true })); await refreshAfterChange(); }),
              });
            }}>{data.raceVisible ? "Hide live counts" : "Show live counts"}</Button>
          </div>}
        </section>
        {(data.phase === "setup" || data.phase === "open" || codes.length > 0) && <section className="host-card host-codes">
          <div className="section-heading"><div><h2>Attendee codes</h2><p>Hand one unique 3-digit code to each guest at check-in. Save each batch as soon as you generate it.</p><p>{codesRemaining} of 1,000 codes available · 000–999</p></div><Ticket size={22} /></div>
          {(data.phase === "setup" || data.phase === "open") && <form onSubmit={issue} className="issue-form">
            <label>Number of codes<Input type="number" min={1} max={Math.max(1, maxBatch)} disabled={maxBatch === 0} value={Number.isNaN(count) ? "" : Math.min(count, Math.max(1, maxBatch))} onChange={(event) => setCount(event.target.valueAsNumber)} required /></label>
            <Button type="submit" disabled={busy || maxBatch === 0}><Plus />{maxBatch === 0 ? "All codes issued" : "Generate codes"}</Button>
          </form>}
          {codes.length > 0 && <div className="code-batch"><div><strong>Latest batch · {codes.length} codes</strong><Button variant="outline" onClick={download}>Download CSV</Button></div>
            <ul>{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul></div>}
        </section>}
        <section className="host-card host-nominees">
          <div className="section-heading"><div><h2>Nominees</h2><p>{data.phase === "setup" ? "Add 5 contestants for Best Dress Female and 5 for Best Dress Male, with optional portraits." : "The ballot roster is locked."}</p>
            <p>Highest votes win each category. Tied leaders share the win.</p>
          </div><ClipboardList size={22} /></div>
          {data.phase === "setup" && (editing || categories.some(({ id }) => data.nominees.filter((nominee) => nominee.category === id).length < contestantsPerCategory)
            ? <NomineeForm key={`${editing?.id ?? "new"}-${formVersion}`} editing={editing} nominees={data.nominees} onSave={save} onCancel={() => setEditing(null)} busy={busy} />
            : <p className="positive">Both categories are full. Edit or remove a contestant below to change the roster.</p>)}
          <div className="category-switch" role="group" aria-label="Manage category">
            {categories.map(({ id, label }) => <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
              {label} <span>{data.nominees.filter((nominee) => nominee.category === id).length}/{contestantsPerCategory}</span>
            </button>)}
          </div>
          <ul className="nominee-admin-list">
            {data.nominees.filter((nominee) => nominee.category === category).map((nominee) => <li key={nominee.id}>
              <div className="mini-portrait"><Portrait nominee={nominee} key={nominee.photo ?? ""} /></div><strong>{nominee.name}</strong>
              {data.phase === "setup" && <>
                <Button size="icon" variant="ghost" disabled={busy} onClick={() => setEditing(nominee)} aria-label={`Edit ${nominee.name}`}><Pencil /></Button>
                <Button size="icon" variant="ghost" disabled={busy} onClick={() => remove(nominee)} aria-label={`Remove ${nominee.name}`}><Trash2 /></Button>
              </>}
            </li>)}
          </ul>
          {!data.nominees.some((nominee) => nominee.category === category) && <p className="empty-text">No nominees in this category yet.</p>}
        </section>
        <Results data={data} />
      </div>}
    </main>
    <Footer />
    <ConfirmDialog request={confirmation} onDismiss={() => setConfirmation(null)} />
  </div>;
}

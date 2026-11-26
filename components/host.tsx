"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, CircleAlert, ClipboardList, Eye, EyeOff, Images, ImagePlus, LoaderCircle, LockKeyhole, LogOut, Monitor, Pencil, Plus, RotateCcw, Sailboat, ScanLine, Ticket, Trash2, Trophy, Unlock, Users, X } from "lucide-react";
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
  revealed: { phase: "open", label: "Reopen voting", confirm: "Reopen voting? The current results will be hidden and guests can submit ballots again." },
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

  const shownPhoto = file && preview ? preview : editing?.photo ?? "";
  const defaultCategory = editing?.category ??
    categories.find(({ id }) => nominees.filter((nominee) => nominee.category === id).length < contestantsPerCategory)?.id;

  return <form className="roster-editor" ref={form} onSubmit={submit}>
    {editing && <input type="hidden" name="id" value={editing.id} />}
    <div className="roster-editor-head"><div>
      <h3>{editing ? "Edit nominee" : "Add a nominee"}</h3>
      <p>{editing ? "Update this contestant without changing their ballots." : "Add one contestant to the selected award. Portraits are optional."}</p>
    </div></div>
    <div className="roster-editor-body">
      <div className="roster-fields">
        <label className="host-field">Nominee name
          <Input name="name" placeholder="e.g. Maria Santos" defaultValue={editing?.name} maxLength={100} required />
        </label>
        <label className="host-field">Category
          <select name="category" className="host-select" defaultValue={defaultCategory}>
            {categories.map(({ id, label }) => <option key={id} value={id} disabled={id !== editing?.category && nominees.filter((nominee) => nominee.category === id).length >= contestantsPerCategory}>{label}</option>)}
          </select>
        </label>
        <label className="host-field host-upload">
          <span className="host-field-label"><ImagePlus size={16} /> Portrait</span>
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          <small>Optional. JPEG, PNG, WebP or AVIF, up to 4 MB.</small>
        </label>
        {editing?.photo && <label className="host-check"><input name="removePhoto" type="checkbox" /> Remove current portrait</label>}
        <div className="roster-editor-actions">
          <Button type="submit" disabled={busy}>{editing ? <Pencil /> : <Plus />} {editing ? "Save nominee" : "Add nominee"}</Button>
          {editing && <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}><X /> Cancel</Button>}
        </div>
      </div>
      <div className={`roster-preview ${shownPhoto ? "" : "is-empty"}`}>
        {shownPhoto ? <img src={shownPhoto} alt="Portrait preview" /> : <><ImagePlus size={24} /><span>Portrait preview</span></>}
      </div>
    </div>
  </form>;
}

export function Host() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
  const rosterEditable = data?.phase === "setup" || data?.phase === "closed";
  const hasEmptyCategory = !!data && categories.some(({ id }) => data.nominees.filter((nominee) => nominee.category === id).length < contestantsPerCategory);
  const codesRemaining = data?.codesRemaining ?? 1000;
  const maxBatch = Math.min(500, codesRemaining);
  const stageView = data?.stageView ?? "qr";
  const stageCategory = data?.stageCategory ?? "female";
  const canShowResults = data?.phase === "closed" || data?.phase === "revealed";
  const revealedAwards = data?.revealStarted ?? {};
  const resultsReady = data?.phase === "revealed" &&
    (Object.keys(revealedAwards).length === 0 || (!!revealedAwards.female && !!revealedAwards.male));
  const nomineeCount = data?.nominees.length ?? 0;
  const rowTotal = categories.length * contestantsPerCategory;
  const viewLabel = stageViews.find(({ id }) => id === stageView)?.label ?? "Voting QR";
  const phaseHint = data?.phase === "setup"
    ? rosterReady
      ? data.issued
        ? "Roster and attendee codes are ready. Open voting when you are."
        : "Generate attendee codes before opening voting."
      : "Add exactly five nominees in each category to open voting."
    : data?.phase === "open"
      ? "Voting is live. Share the QR and watch ballots arrive."
      : data?.phase === "closed"
        ? "Voting is closed. Reopen the ballot or show the results on the projector."
        : data?.phase === "revealed"
          ? "Results are live. Reopen voting or replay a race."
          : "";
  const rosterDescription = data?.phase === "setup"
    ? "Add exactly five contestants per award. Portraits are optional."
    : data?.phase === "closed"
      ? "Voting is closed. Update names and portraits before reopening."
      : data?.phase === "open"
        ? "The roster is locked while voting is open."
        : "The roster is locked after the results are announced.";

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

  function resetRace() {
    void run(async () => {
      await api("host/display", post({ reset: true }));
      await refreshAfterChange();
    }, "Projector race reset. Waiting for Show results.");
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

  function toggleLive() {
    if (!data) return;
    if (data.raceVisible) {
      void run(async () => { await api("host/display", post({ visible: false })); await refreshAfterChange(); });
      return;
    }
    setConfirmation({
      title: "Show live counts",
      message: "Nominee vote totals will become public on the projector during voting.",
      label: "Show live counts",
      onConfirm: () => void run(async () => { await api("host/display", post({ visible: true })); await refreshAfterChange(); }),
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
      {loading ? <div className="host-loading" role="status"><LoaderCircle className="host-spinner" aria-hidden /><div><strong>Loading host controls…</strong><span>Connecting to the voting service.</span></div></div> :
        !signedIn || !data ? <section className="host-auth">
          <div className="host-auth-panel">
            <p className="host-kicker">PNB Mindanao 6 · Christmas In The Tropics</p>
            <h1>Voting host</h1>
            <p className="host-auth-lede">Run the ballot, manage the guest list, and control the projector from one place.</p>
            <p className="host-auth-note"><LockKeyhole size={16} /> Host access only</p>
          </div>
          <form className="host-auth-card" onSubmit={signIn}>
            <div className="host-auth-mark"><LockKeyhole size={26} /></div>
            <div><h2>Host sign-in</h2><p>Enter the password set for this event.</p></div>
            <label className="host-field">Host password
              <div className="host-password">
                <Input type={showPassword ? "text" : "password"} autoComplete="current-password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} required />
                <button type="button" className="host-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>
            {error && <p className="host-alert error" role="alert"><CircleAlert size={17} /><span>{error}</span></p>}
            <Button type="submit" size="lg" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          </form>
        </section> : <>
          <section className="host-command" aria-label="Event command">
            <div className="host-command-main">
              <p className="host-kicker">PNB Mindanao 6 · Christmas In The Tropics</p>
              <div className="host-command-title"><h1>Voting host</h1><Status phase={data.phase} /></div>
              <p className="host-command-lede">One page for the ballot, the guest codes, and the projector.</p>
            </div>
            <div className="host-command-side">
              <div className="host-command-metrics">
                <div className="host-command-metric"><Ticket /><div><strong>{data.issued ?? 0}</strong><span>codes issued</span></div></div>
                <div className="host-command-metric"><Users /><div><strong>{data.turnout ?? 0}</strong><span>ballots cast</span></div></div>
                <div className="host-command-metric"><ClipboardList /><div><strong>{nomineeCount}/{rowTotal}</strong><span>roster</span></div></div>
              </div>
              <div className="host-command-actions">
                {nextPhase[data.phase] && <Button size="lg" className="host-primary" disabled={busy || (data.phase === "setup" && (!rosterReady || !data.issued)) || ((data.phase === "closed" || data.phase === "revealed") && !rosterReady)} onClick={phaseChange}>
                  {data.phase === "closed" || data.phase === "revealed" ? <Unlock /> : <LockKeyhole />}{nextPhase[data.phase]?.label}
                </Button>}
                <Button variant="outline" className="host-light" onClick={openProjector}><Monitor /> Show projector</Button>
                <Button variant="ghost" className="host-signout" disabled={busy} onClick={signOut}><LogOut /> Sign out</Button>
              </div>
            </div>
            <p className="host-command-hint">{phaseHint}</p>
          </section>
          {error && <p className="host-alert error" role="alert"><CircleAlert size={17} /><span>{error}</span></p>}
          {info && <p className="host-alert success" role="status"><CheckCircle2 size={17} /><span>{info}</span></p>}
          <div className="host-console">
            <section className="host-panel host-projector">
              <div className="host-panel-head">
                <div className="host-panel-icon"><Monitor size={20} /></div>
                <div><h2>Projector</h2><p>Choose what your guests see. Every change lands in the projector window.</p></div>
                <span className="host-chip">{viewLabel}</span>
              </div>
              <div className="host-control-groups">
                <div className="host-control-group"><span className="host-control-label">Screen</span>
                  <div className="host-segmented" role="group" aria-label="Projector view">
                    {stageViews.map(({ id, label, icon: Icon }) => <button key={id} type="button" disabled={busy || (id === "results" && !resultsReady)} aria-pressed={stageView === id} onClick={() => chooseStageView(id)}><Icon size={15} />{label}</button>)}
                  </div>
                </div>
                <div className="host-control-group"><span className="host-control-label">Award</span>
                  <div className="host-segmented" role="group" aria-label="Race award">
                    {categories.map(({ id, label }) => <button key={id} type="button" disabled={busy} aria-pressed={stageCategory === id} onClick={() => chooseStageCategory(id)}>{label}</button>)}
                  </div>
                </div>
              </div>
              <div className="host-playback">
                <div className="host-playback-copy"><h3>Results playback</h3><p>Play the selected award&apos;s sail race. Each sail counts one vote at a time; the winner reaches the finish first, then the rest of the fleet catches up.</p></div>
                <div className="host-playback-actions">
                  <Button variant="outline" disabled={busy} onClick={resetRace}><RotateCcw /> Reset race</Button>
                  <Button size="lg" disabled={busy || !canShowResults} onClick={showResults}><Trophy /> Show results</Button>
                </div>
                {!canShowResults && <p className="field-hint">Close voting before showing results.</p>}
                {data.phase === "revealed" && !resultsReady && <p className="field-hint">Show the other award&apos;s results to unlock the portrait Results view.</p>}
              </div>
              {data.phase !== "revealed" && <div className="host-setting">
                <div><h3>Live vote counts</h3><p>Show running totals in the race view while voting is open. Leave this off to keep counts hidden until you show results.</p></div>
                <div className="host-setting-control">
                  <span className={`host-setting-state ${data.raceVisible ? "is-on" : ""}`}>{data.raceVisible ? "Public" : "Hidden"}</span>
                  <button type="button" role="switch" aria-checked={!!data.raceVisible} aria-label="Show live vote counts" className="host-switch" disabled={busy} onClick={toggleLive}><span /></button>
                </div>
              </div>}
            </section>
            {(data.phase === "setup" || data.phase === "open" || codes.length > 0) && <section className="host-panel host-codes">
              <div className="host-panel-head">
                <div className="host-panel-icon"><Ticket size={20} /></div>
                <div><h2>Attendee codes</h2><p>One unique 3-digit code per guest. Save each batch before you leave this page.</p></div>
                <span className="host-chip">{codesRemaining} left</span>
              </div>
              {(data.phase === "setup" || data.phase === "open") && <form className="host-generate" onSubmit={issue}>
                <label className="host-field">Codes to generate
                  <Input type="number" min={1} max={Math.max(1, maxBatch)} disabled={maxBatch === 0} value={Number.isNaN(count) ? "" : Math.min(count, Math.max(1, maxBatch))} onChange={(event) => setCount(event.target.valueAsNumber)} required />
                </label>
                <Button type="submit" disabled={busy || maxBatch === 0}><Plus />{maxBatch === 0 ? "All codes issued" : "Generate codes"}</Button>
              </form>}
              {codes.length > 0 ? <div className="host-batch">
                <div className="host-batch-head"><div><strong>Latest batch</strong><span>{codes.length} {codes.length === 1 ? "code" : "codes"} · download now</span></div><Button variant="outline" onClick={download}>Download CSV</Button></div>
                <ul className="host-code-list">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
              </div> : <p className="field-hint">Each code can submit one ballot covering both awards.</p>}
            </section>}
            <section className="host-panel host-roster">
              <div className="host-panel-head">
                <div className="host-panel-icon"><ClipboardList size={20} /></div>
                <div><h2>Nominee roster</h2><p>{rosterDescription}</p></div>
                <span className="host-chip">{nomineeCount} / {rowTotal}</span>
              </div>
              {rosterEditable && (editing || hasEmptyCategory)
                ? <NomineeForm key={`${editing?.id ?? "new"}-${formVersion}`} editing={editing} nominees={data.nominees} onSave={save} onCancel={() => setEditing(null)} busy={busy} />
                : rosterEditable ? <p className="roster-note">Both categories are full. Choose Edit on a contestant to update their details.</p> : null}
              <div className="roster-toolbar">
                <div className="host-segmented" role="group" aria-label="Roster category">
                  {categories.map(({ id, label }) => <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>{label}<span className="host-count">{data.nominees.filter((nominee) => nominee.category === id).length}/{contestantsPerCategory}</span></button>)}
                </div>
              </div>
              <ul className="roster-list">
                {data.nominees.filter((nominee) => nominee.category === category).map((nominee) => <li key={nominee.id} className="roster-row">
                  <div className="roster-thumb"><Portrait nominee={nominee} key={nominee.photo ?? ""} /></div>
                  <div className="roster-person"><strong>{nominee.name}</strong><span>{categories.find(({ id }) => id === nominee.category)?.label}</span></div>
                  {rosterEditable && <div className="roster-actions">
                    <Button size="icon" variant="ghost" disabled={busy} onClick={() => setEditing(nominee)} aria-label={`Edit ${nominee.name}`}><Pencil /></Button>
                    <Button size="icon" variant="ghost" disabled={busy} onClick={() => remove(nominee)} aria-label={`Remove ${nominee.name}`}><Trash2 /></Button>
                  </div>}
                </li>)}
              </ul>
              {!data.nominees.some((nominee) => nominee.category === category) && <p className="empty-text">No nominees in this category yet.</p>}
            </section>
            <Results data={data} />
          </div>
        </>}
    </main>
    <Footer />
    <ConfirmDialog request={confirmation} onDismiss={() => setConfirmation(null)} />
  </div>;
}

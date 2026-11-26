"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, CircleAlert, Star, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyBallot, Footer, Header, PollHero, Portrait, useSnapshot } from "@/components/shared";
import { api, categories, type Category, type Nominee } from "@/lib/types";

const receiptKey = "pnb-runway-receipt-v1";
const selectionKey = "pnb-runway-selection-v1";

export function Ballot() {
  const { data, problem } = useSnapshot("ballot");
  const [category, setCategory] = useState<Category>("female");
  const [selection, setSelection] = useState<Record<Category, string>>({ female: "", male: "" });
  const [review, setReview] = useState(false);
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [justVoted, setJustVoted] = useState(false);
  const ballotRef = useRef<HTMLElement>(null);
  const nominees = data?.nominees ?? [];
  const voted = !!receipt;
  const choice = (id: Category) => nominees.find((item) => item.id === selection[id] && item.category === id);
  const selectedCount = Number(!!choice("female")) + Number(!!choice("male"));
  const picksMarked = selectedCount === 2;
  const ballotVisible = !!data && (voted || (data.phase === "open" && !review));

  useEffect(() => {
    try {
      const savedReceipt = localStorage.getItem(receiptKey) ?? "";
      setReceipt(savedReceipt);
      const saved = savedReceipt ? localStorage.getItem(selectionKey) : null;
      if (saved) {
        const picks = JSON.parse(saved) as { female?: unknown; male?: unknown };
        setSelection({
          female: typeof picks.female === "string" ? picks.female : "",
          male: typeof picks.male === "string" ? picks.male : "",
        });
      }
    } catch { /* Voting works without browser storage. */ }
  }, []);

  useEffect(() => {
    if (!justVoted) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ballotRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    setJustVoted(false);
  }, [justVoted]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api<{ receipt: string }>("cast", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, femaleId: selection.female, maleId: selection.male }),
      });
      setReceipt(result.receipt);
      setReview(false);
      setJustVoted(true);
      setCode("");
      try {
        localStorage.setItem(receiptKey, result.receipt);
        localStorage.setItem(selectionKey, JSON.stringify(selection));
      } catch { /* Receipt is still shown. */ }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to submit your ballot.");
    } finally {
      setBusy(false);
    }
  }

  function choose(nominee: Nominee) {
    setSelection((previous) => ({ ...previous, [nominee.category]: nominee.id }));
  }

  return <MotionConfig reducedMotion="user">
    <div className="app-page ballot-page">
    <Header view="ballot" />
    <main className="page-shell ballot-shell">
      <PollHero phase={data?.phase} />
      {problem && <p className="notice" role="alert"><CircleAlert size={16} /> {problem}</p>}
      {voted ? <motion.section className="voted-banner" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} role="status">
          <BadgeCheck size={32} />
          <div><h2>Ballot counted!</h2><p>Thanks for voting. Your ballot is saved.{picksMarked ? " Your picks are marked below." : ""}</p>
            <p className="receipt-id">Receipt {receipt.slice(0, 8).toUpperCase()}</p></div>
        </motion.section> :
        data?.phase !== "open" ? <EmptyBallot text={!data ? "Loading the ballot…" : data.phase === "revealed" ? "Thanks for joining us! The results are being announced on the event screen." : data.phase === "closed" ? "Voting has ended. Thanks for joining us!" : "The ballot will open automatically when the host is ready."} /> :
        review ? <motion.section className="ballot-form-panel" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setReview(false); setError(""); }}><ArrowLeft /> Back to nominees</Button>
          <h2>Review your ballot</h2>
          <div className="review-cards">
            {categories.map(({ id, label }) => {
              const nominee = choice(id);
              return nominee ? <div className="review-pick" key={id}>
                <p className="eyebrow">{label}</p>
                <button type="button" className="nominee-card" aria-pressed="true" disabled>
                  <div className="portrait-frame"><Portrait nominee={nominee} priority />
                    <span className="portrait-star" aria-hidden><Check size={17} /></span>
                  </div>
                  <span className="nominee-name">{nominee.name}</span>
                </button>
              </div> : null;
            })}
          </div>
          <form onSubmit={submit}>
            <label htmlFor="attendee-code"><Ticket size={17} /> Attendee code</label>
            <Input id="attendee-code" name="attendee-code" value={code} type="text" inputMode="numeric" pattern="[0-9]{3}" autoComplete="off" spellCheck={false}
              minLength={3} maxLength={3} required onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="007" aria-describedby="code-hint" />
            <p className="field-hint" id="code-hint">Enter your 3-digit code from check-in, including leading zeros. Each code submits one ballot covering both awards.</p>
            {error && <p className="notice" role="alert"><CircleAlert size={16} /> {error}</p>}
            <Button type="submit" size="lg" disabled={busy || selectedCount !== 2}>{busy ? "Submitting…" : "Submit ballot"}<Check /></Button>
          </form>
        </motion.section> : null}
      {ballotVisible && <section className="ballot-section" aria-label={voted ? "Your ballot" : "Nominees"} ref={ballotRef}>
        <div className="section-heading"><div><h2>{voted ? "Your ballot" : "Choose your favourites"}</h2><p>{voted ? (picksMarked ? "Your ballot is locked. The nominees you chose are marked." : "Your ballot is locked.") : "Choose 1 of 5 contestants in each category. Highest votes win; tied leaders share the win."}</p></div>
          <span className="selected-count" aria-live="polite">{voted ? "Ballot submitted" : `${selectedCount} of 2 selected`}</span></div>
        <div className="category-switch" role="group" aria-label="Award category">
          {categories.map(({ id, label }) => <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
            {label}{choice(id) && <Check size={15} aria-label={voted ? "Your pick" : "Choice selected"} />}
          </button>)}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div className="nominee-grid" key={category} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {nominees.filter((nominee) => nominee.category === category).map((nominee, index) => {
              const selected = selection[category] === nominee.id;
              return <button type="button" className="nominee-card" key={nominee.id} onClick={() => choose(nominee)}
                aria-pressed={selected} disabled={voted}>
                <div className="portrait-frame"><Portrait nominee={nominee} priority={index < 2} />
                  {(selected || !voted) && <span className="portrait-star" aria-hidden>{selected ? <Check size={17} /> : <Star size={17} />}</span>}
                  {voted && selected && <span className="your-vote"><Check size={13} /> Your vote</span>}
                </div>
                <span className="nominee-name">{nominee.name}</span>
              </button>;
            })}
          </motion.div>
        </AnimatePresence>
        {!voted && <div className="ballot-actions">
          {selectedCount === 2 ? <Button size="lg" onClick={() => setReview(true)}>Review ballot <ArrowRight /></Button> :
            <Button size="lg" disabled={!choice(category)} onClick={() => setCategory(category === "female" ? "male" : "female")}>
              {category === "female" ? "Go to Best Dressed Male" : "Go to Best Dressed Female"} <ArrowRight />
            </Button>}
        </div>}
      </section>}
    </main>
    <Footer />
    </div>
  </MotionConfig>;
}

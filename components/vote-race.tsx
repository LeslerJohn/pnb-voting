"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Flag, Trophy, Waves } from "lucide-react";
import { Portrait } from "@/components/shared";
import { categories, type Category, type Nominee, type Snapshot } from "@/lib/types";

const stepVotes = 1;
const stepMs = 200;
const revealStartDelayMs = 3000;
const catchUpMs = 1200;
const catchUpStaggerMs = 150;
const maxLanes = 5;

/** Votes already counted at a given elapsed time. */
function countedVotes(votes: number, elapsed: number) {
  if (elapsed <= 0) return 0;
  return Math.min(votes, Math.floor(elapsed / stepMs) * stepVotes);
}

/** Fractional votes used to move boats smoothly between count ticks. */
function fractionalVotes(votes: number, elapsed: number) {
  if (elapsed <= 0) return 0;
  return Math.min(votes, elapsed / stepMs * stepVotes);
}

export function VoteRace({ data, category, revealStarted, connectionProblem = false }: {
  data: Snapshot; category: Category; revealStarted?: string; connectionProblem?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const nominees = data.nominees.filter((nominee) => nominee.category === category).slice(0, maxLanes);
  const label = categories.find(({ id }) => id === category)?.label ?? "";
  const rawTally = data.raceResults ?? data.results;
  const rawCounts = new Map(rawTally?.map((item) => [item.id, item.votes]));
  const rawFinalVotes = (id: string) => rawCounts.get(id) ?? 0;
  const finalLeaderVotes = Math.max(0, ...nominees.map((nominee) => rawFinalVotes(nominee.id)));
  const scale = Math.max(1, finalLeaderVotes);
  const voteWord = scale === 1 ? "vote" : "votes";
  const parsedReveal = revealStarted ? Date.parse(revealStarted) : Number.NaN;
  const revealAt = Number.isFinite(parsedReveal) ? parsedReveal : null;
  const countDuration = Math.ceil(finalLeaderVotes / stepVotes) * stepMs;
  const ranks = new Map(nominees.map((nominee) => [
    nominee.id,
    nominees.filter((other) => rawFinalVotes(other.id) > rawFinalVotes(nominee.id)).length,
  ]));
  const catchUpTail = finalLeaderVotes > 0
    ? Math.max(0, ...ranks.values()) * catchUpStaggerMs + catchUpMs
    : 0;
  const raceDuration = countDuration + catchUpTail;
  const [now, setNow] = useState(() => Date.now());
  const playWindow = revealStartDelayMs + raceDuration;
  // A stored reveal only lights up the race while the play is fresh or still running.
  const playFresh = revealAt !== null && now - revealAt <= playWindow + 500;
  const phaseFinal = data.phase === "revealed";
  const categoryRevealed = !phaseFinal || playFresh;
  const final = phaseFinal && categoryRevealed;
  const tally = categoryRevealed ? rawTally : null;
  const counts = categoryRevealed ? rawCounts : new Map<string, number>();
  const finalVotes = (id: string) => counts.get(id) ?? 0;
  const elapsed = revealAt === null ? null : Math.max(0, now - revealAt - revealStartDelayMs);
  const racing = !!tally && final && revealAt !== null && !reducedMotion && countDuration > 0 && (elapsed ?? 0) < countDuration;
  const catchingUp = !!tally && final && revealAt !== null && !reducedMotion && catchUpTail > 0 &&
    (elapsed ?? 0) >= countDuration && (elapsed ?? 0) < raceDuration;
  const raceFinished = !racing && !catchingUp;
  const shownVotes = (id: string) => {
    if (!tally) return null;
    return racing ? countedVotes(finalVotes(id), elapsed ?? 0) : finalVotes(id);
  };
  const shown = new Map(nominees.map((nominee) => [nominee.id, shownVotes(nominee.id) ?? 0]));
  const shownLeader = Math.max(0, ...nominees.map((nominee) => shown.get(nominee.id) ?? 0));
  const leaders = nominees.filter((nominee) => finalVotes(nominee.id) === finalLeaderVotes);
  const totalShown = nominees.reduce((total, nominee) => total + (shown.get(nominee.id) ?? 0), 0);
  const totalFinal = nominees.reduce((total, nominee) => total + finalVotes(nominee.id), 0);
  const boatLeft = (nominee: Nominee) => {
    if (!tally) return 0;
    if (!final) return finalLeaderVotes > 0 ? 100 * rawFinalVotes(nominee.id) / finalLeaderVotes : 0;
    if (finalLeaderVotes === 0) return 0;
    const finalShare = 100 * rawFinalVotes(nominee.id) / finalLeaderVotes;
    if (racing) return 100 * fractionalVotes(rawFinalVotes(nominee.id), elapsed ?? 0) / finalLeaderVotes;
    if (catchingUp) {
      const start = countDuration + (ranks.get(nominee.id) ?? 0) * catchUpStaggerMs;
      const progress = Math.min(1, Math.max(0, ((elapsed ?? 0) - start) / catchUpMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      return finalShare + (100 - finalShare) * eased;
    }
    return 100;
  };

  useEffect(() => {
    if (revealAt === null || !phaseFinal || reducedMotion || raceDuration <= 0) return;
    setNow(Date.now());
    let frame = 0;
    const wait = Math.max(0, revealAt + revealStartDelayMs - Date.now());
    const timer = window.setTimeout(() => {
      const tick = () => {
        const current = Date.now();
        setNow(current);
        if (current - revealAt < revealStartDelayMs + raceDuration) frame = window.requestAnimationFrame(tick);
      };
      tick();
    }, wait);
    return () => {
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [revealAt, phaseFinal, reducedMotion, raceDuration]);

  const status = connectionProblem ? "Connection interrupted · showing the last counts" :
    racing ? `${totalShown} of ${totalFinal} votes counted · final results` :
    final ? `${data.turnout ?? 0} ballots counted · final results` :
    tally ? `${data.turnout ?? 0} ballots counted · live standings` :
    "Boats are ready. The host will reveal the results.";
  const heading = racing ? "The results are sailing in" :
    catchingUp ? "The fleet is coming ashore" :
    final && tally ? "The results are ashore" :
    "Sail for your favourite";

  return <section className="vote-race" aria-label="Tropical voting race">
    <div className="regatta-heading">
      <div><p className="race-kicker"><Waves size={17} /> The Christmas regatta</p>
        <h2>{heading}</h2>
        <p>{status}</p>
      </div>
    </div>
    <div className="race-toolbar">
      <span className="race-category">{label}</span>
      {tally && !racing && finalLeaderVotes > 0 && <span className="course-scale">Course scale · {scale} {voteWord}</span>}
    </div>
    <div className={`regatta-course ${reducedMotion ? "" : "waves-moving"}`}>
      <div className="regatta-ruler" aria-hidden><span>START</span><span><Flag size={14} /> {tally && !racing && finalLeaderVotes > 0 ? `${scale} ${voteWord.toUpperCase()}` : "FINISH"}</span></div>
      {nominees.length === 0 ? <p className="race-empty">Nominees will appear here when the host adds them.</p> :
        nominees.map((nominee) => {
          const votes = shown.get(nominee.id) ?? 0;
          const leading = !!tally && !racing && shownLeader > 0 && votes === shownLeader;
          return <div className={`race-lane ${leading ? "race-leading" : ""}`} key={nominee.id}>
            <div className="race-nominee">
              <div className="race-portrait"><Portrait nominee={nominee} /></div>
              <div><strong>{nominee.name}</strong>
                <span>{tally ? `${votes} ${votes === 1 ? "vote" : "votes"}` : "Counts hidden"}</span></div>
              {leading && <Trophy size={17} aria-label={final && !racing ? "Highest vote total" : "Currently leading"} />}
            </div>
            <div className="race-water">
              <div className="sailing-range">
                <motion.div className="race-boat-position" initial={{ left: "0%" }}
                  animate={{ left: `${boatLeft(nominee)}%` }}
                  transition={{ duration: reducedMotion ? 0 : racing || catchingUp ? 0 : final ? 3.2 : 1.3, ease: [0.16, 1, 0.3, 1] }}>
                  <div className="race-boat">
                    <img src="/regatta-boat.webp" alt="" width={100} height={90} />
                    <span className="sail-count">{tally ? votes : "?"}</span>
                  </div>
                </motion.div>
              </div>
            </div>
          </div>;
        })}
    </div>
    <div className={`regatta-footer ${final && raceFinished ? "regatta-final-footer" : ""}`}>
      {racing ? <p>Counting the votes…</p> :
        catchingUp ? <p>The winner has crossed the line…</p> :
        final && tally ? <div className="regatta-winners" role="status">
          {finalLeaderVotes === 0 ? <p>No votes were cast in this category.</p> : <>
            <Trophy size={19} /><p><strong>{leaders.map((nominee) => nominee.name).join(" & ")}</strong>
              {leaders.length > 1 ? " · tied for first" : " · winner"} · {finalLeaderVotes} votes</p>
          </>}
        </div> : <p>{tally ? "The course scale adjusts with the leader. Equal votes travel the same distance." : "The race begins when the host shows the results."}</p>}
    </div>
  </section>;
}

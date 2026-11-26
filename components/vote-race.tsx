"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Flag, Pause, Play, Trophy, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Portrait } from "@/components/shared";
import { categories, type Category, type Snapshot } from "@/lib/types";

const lanesPerPage = 5;

export function VoteRace({ data, connectionProblem = false }: { data: Snapshot; connectionProblem?: boolean }) {
  const [category, setCategory] = useState<Category>("female");
  const [page, setPage] = useState(0);
  const [moving, setMoving] = useState(true);
  const reducedMotion = useReducedMotion();
  const tally = data.raceResults ?? data.results;
  const nominees = data.nominees.filter((nominee) => nominee.category === category);
  const pageCount = Math.max(1, Math.ceil(nominees.length / lanesPerPage));
  const currentPage = Math.min(page, pageCount - 1);
  const counts = new Map(tally?.map((item) => [item.id, item.votes]));
  const leaderVotes = Math.max(0, ...nominees.map((nominee) => counts.get(nominee.id) ?? 0));
  const scale = Math.max(10, Math.ceil(leaderVotes * 1.15 / 10) * 10);
  const final = data.phase === "revealed";
  const leaders = nominees.filter((nominee) => counts.get(nominee.id) === leaderVotes);
  const animated = moving && !reducedMotion;

  // Stop decorative movement when the device requests reduced motion.
  useEffect(() => { if (reducedMotion) setMoving(false); }, [reducedMotion]);

  return <section className="vote-race" aria-label="Tropical voting race">
    <div className="regatta-heading">
      <div><p className="race-kicker"><Waves size={17} /> The Christmas regatta</p>
        <h2>{final ? "The results are ashore" : "Sail for your favourite"}</h2>
        <p>{connectionProblem ? "Connection interrupted · showing the last counts" : final ? `${data.turnout ?? 0} ballots counted · final results` :
          tally ? `${data.turnout ?? 0} ballots counted · live standings` : "Boats are ready. The host will reveal the counts."}</p>
      </div>
      <Button variant="outline" onClick={() => setMoving(!moving)} aria-pressed={!moving} disabled={!!reducedMotion}>
        {moving ? <Pause /> : <Play />}{moving ? "Pause waves" : "Animate waves"}
      </Button>
    </div>
    <div className="race-toolbar">
      <div className="category-switch" role="group" aria-label="Race award category">
        {categories.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === category}
          onClick={() => { setCategory(id); setPage(0); }}>{label}</button>)}
      </div>
      {tally && <span className="course-scale">Course scale · {scale} votes</span>}
    </div>
    <div className={`regatta-course ${animated ? "waves-moving" : ""}`}>
      <div className="regatta-ruler" aria-hidden><span>START</span><span><Flag size={14} /> {scale} VOTES</span></div>
      {nominees.length === 0 ? <p className="race-empty">Nominees will appear here when the host adds them.</p> :
        nominees.slice(currentPage * lanesPerPage, (currentPage + 1) * lanesPerPage).map((nominee) => {
          const votes = counts.get(nominee.id) ?? 0;
          const leading = !!tally && votes > 0 && votes === leaderVotes;
          return <div className={`race-lane ${leading ? "race-leading" : ""}`} key={nominee.id}>
            <div className="race-nominee">
              <div className="race-portrait"><Portrait nominee={nominee} /></div>
              <div><strong>{nominee.name}</strong>
                <span>{tally ? `${votes} ${votes === 1 ? "vote" : "votes"}` : "Counts hidden"}</span></div>
              {leading && <Trophy size={17} aria-label={final ? "Highest vote total" : "Currently leading"} />}
            </div>
            <div className="race-water">
              <div className="sailing-range">
                <motion.div className="race-boat-position" initial={{ left: "0%" }}
                  animate={{ left: `${tally ? 100 * votes / scale : 0}%` }}
                  transition={{ duration: reducedMotion ? 0 : final ? 3.2 : 1.3, ease: [0.16, 1, 0.3, 1] }}>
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
    <div className={`regatta-footer ${final ? "regatta-final-footer" : ""}`}>
      {final && tally ? <div className="regatta-winners" role="status">
        {leaderVotes === 0 ? <p>No votes were cast in this category.</p> : <>
          <Trophy size={19} /><p><strong>{leaders.map((nominee) => nominee.name).join(" & ")}</strong>
            {leaders.length > 1 ? " · tied for first" : " · winner"} · {leaderVotes} votes</p>
        </>}
      </div> : <p>{tally ? "The course scale adjusts with the leader. Equal votes travel the same distance." : "Scan the event QR to cast your ballot."}</p>}
      {pageCount > 1 && <div className="race-pages">
        <Button variant="outline" size="icon" aria-label="Previous race lanes" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button>
        <span>{currentPage + 1} / {pageCount}</span>
        <Button variant="outline" size="icon" aria-label="Next race lanes" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button>
      </div>}
    </div>
  </section>;
}

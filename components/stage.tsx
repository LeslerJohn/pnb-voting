"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { ScanLine, Users } from "lucide-react";
import QRCode from "qrcode";
import { Footer, Header, PollHero, Portrait, Results, useSnapshot } from "@/components/shared";
import { categories } from "@/lib/types";
import { VoteRace } from "@/components/vote-race";

export function Stage() {
  const { data, problem } = useSnapshot("stage");
  const [url, setUrl] = useState("");
  const [image, setImage] = useState("");
  const [notice, setNotice] = useState("");
  const [slide, setSlide] = useState(0);
  const total = data?.nominees.length ?? 0;
  const nominee = total ? data?.nominees[slide % total] : undefined;
  const view = data?.stageView ?? "qr";
  const category = data?.stageCategory ?? "female";
  const revealedAwards = data?.revealStarted ?? {};
  const resultsReady = data?.phase === "revealed" &&
    (Object.keys(revealedAwards).length === 0 || (!!revealedAwards.female && !!revealedAwards.male));
  const showRace = view === "race";
  const showNominees = view === "nominees" && !!nominee;
  const showResults = view === "results" && resultsReady;
  const showQr = !showRace && !showNominees && !showResults;

  useEffect(() => {
    if (!showNominees || total < 2) return;
    const timer = window.setInterval(() => setSlide((value) => (value + 1) % total), 6000);
    return () => window.clearInterval(timer);
  }, [showNominees, total]);

  useEffect(() => {
    try {
      const target = new URL("/", process.env.NEXT_PUBLIC_VOTING_URL || window.location.origin);
      if (!["http:", "https:"].includes(target.protocol)) throw new Error("Invalid voting URL");
      setUrl(target.href);
      void QRCode.toDataURL(target.href, { width: 768, margin: 3, errorCorrectionLevel: "M" })
        .then(setImage).catch(() => setNotice("The QR code could not be drawn. Use the link below."));
    } catch {
      setNotice("The voting link is invalid. Check NEXT_PUBLIC_VOTING_URL.");
    }
  }, []);

  return <MotionConfig reducedMotion="user">
    <div className="stage-page">
    <Header view="stage" />
    <main className={`page-shell stage-shell ${showRace ? "stage-race" : showNominees || showResults ? "stage-compact" : ""}`}>
      <PollHero phase={data?.phase} />
      {(problem || notice) && <p className="notice" role="alert">{problem || notice}</p>}
      <AnimatePresence mode="wait" initial={false}>
        {showRace && data ? <motion.div className="stage-content" key="race" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .25 }}>
          <VoteRace data={data} category={category} playStarted={data.racePlayStarted?.[category]} held={!!data.raceHold} connectionProblem={!!problem} />
        </motion.div> : showResults && data ? <motion.div className="stage-content" key="results" initial={{ opacity: 0, scale: .98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .35 }}>
          <Results data={data} />
        </motion.div> :
        showNominees && nominee ? <motion.section key="spotlight" className="spotlight" exit={{ opacity: 0 }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div className="spotlight-slide" key={nominee.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .18 }}>
              <p className="eyebrow spotlight-category">{categories.find(({ id }) => id === nominee.category)?.label}</p>
              <div className="spotlight-portrait"><Portrait nominee={nominee} priority /></div>
              <h2>{nominee.name}</h2>
            </motion.div>
          </AnimatePresence>
        </motion.section> :
        <motion.section className="qr-panel" key="qr" exit={{ opacity: 0 }}>
          <div className="qr-copy">
            <p className="eyebrow"><ScanLine size={19} /> Mobile ballot</p>
            <h2>{!data || data.phase === "setup" ? "Voting opens soon" : data.phase === "open" ? "Scan to vote" : "Voting is closed"}</h2>
            <p>{!data || data.phase === "setup" ? "The ballot will open when the host is ready." : data.phase === "open" ? "Open your phone camera and scan. Use your attendee code to choose one nominee for each award." : "Stay tuned for the announcement."}</p>
            {url && <a className="voting-url" href={url}>{url}</a>}
            {data?.turnout != null && <p className="turnout"><Users size={19} /><motion.strong key={data.turnout} initial={{ opacity: .5, y: 4 }} animate={{ opacity: 1, y: 0 }}>{data.turnout}</motion.strong> ballots submitted</p>}
          </div>
          {image && data?.phase === "open" && <img className="qr-image" src={image} alt="QR code for the PNB voting ballot" width="768" height="768" />}
        </motion.section>}
      </AnimatePresence>
    </main>
    <Footer />
    </div>
  </MotionConfig>;
}

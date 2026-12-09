// PublicPages — the two no-login pages a job can hand out: its application form (?apply=TOKEN) and its read-only
// pipeline board (?board=TOKEN). Plain React; edit freely. V is the view-model from PeakCombine.renderVals().
import React from 'react';

const KICKER = {fontFamily: "'JetBrains Mono',monospace", fontSize: "10.5px", fontWeight: "600", letterSpacing: ".14em", textTransform: "uppercase", color: "var(--c-hex-10b981)", marginBottom: "8px"} as any;
const H1 = {margin: "0 0 10px", fontFamily: "'Barlow Condensed',sans-serif", textTransform: "uppercase", fontSize: "clamp(32px,6vw,44px)", fontWeight: "700", letterSpacing: ".01em", lineHeight: "1"} as any;
const CARD = {background: "var(--c-hex-0f1611)", border: "1px solid var(--c-rgba-160-190-170-13)", borderRadius: "14px", padding: "22px 24px"} as any;
const INPUT = {width: "100%", boxSizing: "border-box", background: "var(--c-hex-0b120e)", border: "1px solid var(--c-rgba-160-190-170-18)", borderRadius: "10px", padding: "12px 14px", color: "var(--c-hex-e9f0ea)", fontSize: "14px"} as any;
const FIELD = {fontSize: "12.5px", fontWeight: "600", color: "var(--c-hex-a7b5ab)", marginBottom: "6px"} as any;
const MONO = {fontFamily: "'JetBrains Mono',monospace", fontSize: "10.5px", fontWeight: "600", letterSpacing: ".12em", textTransform: "uppercase", color: "var(--c-hex-7e9186)"} as any;

export function PublicPages({ V }: { V: any }) {
  if (!V.isPublic) return null;
  const brand = (
    <div style={{display: "flex", alignItems: "center", gap: "12px", marginBottom: "28px"}}>
      <div style={{width: "34px", height: "34px", borderRadius: "9px", background: "linear-gradient(135deg,var(--c-hex-10b981),var(--c-hex-0e9f6e))", display: "grid", placeItems: "center", fontFamily: "'Barlow Condensed',sans-serif", fontWeight: "800", color: "var(--c-hex-04120b)", fontSize: "18px"}}>P</div>
      <div>
        <div style={{fontSize: "14px", fontWeight: "800", letterSpacing: ".01em"}}>Peak Sports MGMT</div>
        <div style={{fontSize: "11px", color: "var(--c-hex-7e9186)"}}>Peak Sales Combine</div>
      </div>
    </div>
  );
  const status = (title: string, body: string) => (
    <div style={{...CARD, maxWidth: "560px"}}>
      <div style={KICKER}>{title}</div>
      <p style={{margin: "0", fontSize: "14px", lineHeight: "1.65", color: "var(--c-hex-a7b5ab)"}}>{body}</p>
    </div>
  );
  return (
    <main style={{flex: "1", width: "100%", maxWidth: V.pubKind === 'board' ? "1400px" : V.pubKind === 'careers' ? "1080px" : "760px", margin: "0 auto", padding: "40px clamp(16px,4vw,28px) 80px", boxSizing: "border-box"}}>
      {brand}
      {V.pubLoading ? status('One moment', 'Loading…') : null}
      {V.pubInvalid ? status('Link not valid', 'This link is not active. Check that you copied the whole address, or ask the person who sent it for a new one.') : null}
      {V.pubClosed ? status('Applications closed', 'Applications for this role (' + [V.pubTitle, V.pubProgram].filter(Boolean).join(' · ') + ') are closed for now. Thanks for your interest.') : null}
      {V.pubKind === 'careers' && V.pubOk ? (<>
        <div style={{animation: "fadeUp .4s ease both"}}>
          <div style={KICKER}>Careers · Peak Sports MGMT</div>
          <h1 style={H1}>Sales careers in college athletics.</h1>
          <p style={{margin: "0 0 28px", fontSize: "15px", lineHeight: "1.6", color: "var(--c-hex-a7b5ab)", maxWidth: "620px"}}>Peak builds revenue for college athletics departments. Every role below starts with the Peak Sales Combine — a short, structured look at how you actually sell, not a personality quiz. Apply in two minutes; the assessment takes 20–30 more.</p>
          {V.pubNoJobs ? (<>
            <div style={{...CARD, maxWidth: "560px"}}>
              <div style={KICKER}>No open roles right now</div>
              <p style={{margin: "0", fontSize: "14px", lineHeight: "1.65", color: "var(--c-hex-a7b5ab)"}}>Check back soon — new roles are posted here first.</p>
            </div>
          </>) : null}
          <div style={{display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: "14px"}}>
            {(V.pubJobs ?? []).map((j: any, $index: number) => (<React.Fragment key={$index}>
              <a href={j?.href} style={{...CARD, display: "flex", flexDirection: "column", gap: "8px", textDecoration: "none", color: "var(--c-hex-e9f0ea)", border: "1px solid var(--c-rgba-160-190-170-16)"}}>
                <div style={{fontSize: "19px", fontWeight: "800", lineHeight: "1.2"}}>{j?.title}</div>
                <div style={{fontSize: "13px", color: "var(--c-hex-34d399)", fontWeight: "700"}}>{j?.program}</div>
                {j?.facts ? (<div style={{fontSize: "12px", color: "var(--c-hex-8fa396)"}}>{j?.facts}</div>) : null}
                {j?.excerpt ? (<p style={{margin: "4px 0 0", fontSize: "13px", lineHeight: "1.55", color: "var(--c-hex-a7b5ab)"}}>{j?.excerpt}</p>) : null}
                <div style={{marginTop: "auto", paddingTop: "10px", fontSize: "13px", fontWeight: "800", color: "var(--c-hex-34d399)"}}>View &amp; apply →</div>
              </a>
            </React.Fragment>))}
          </div>
        </div>
      </>) : null}
      {V.pubKind === 'apply' && V.pubOk ? (<>
        <div style={{animation: "fadeUp .4s ease both"}}>
          <a href={V.careersHref} style={{display: "inline-block", marginBottom: "16px", fontSize: "13px", color: "var(--c-hex-8fa396)", textDecoration: "none"}}>← All open roles</a>
          <div style={KICKER}>{V.pubTitle}{V.pubProgram ? ' · ' + V.pubProgram : ''}</div>
          <h1 style={H1}>{V.pubTitle}</h1>
          {(V.pubFacts ?? []).length ? (<>
            <div style={{display: "flex", gap: "8px", flexWrap: "wrap", margin: "0 0 18px"}}>
              {(V.pubFacts ?? []).map((f: any, $index: number) => (<React.Fragment key={$index}>
                <span style={{fontSize: "12.5px", color: "var(--c-hex-d5ded7)", background: "var(--c-hex-0f1611)", border: "1px solid var(--c-rgba-160-190-170-16)", borderRadius: "99px", padding: "6px 12px"}}>{f}</span>
              </React.Fragment>))}
            </div>
          </>) : null}
          {V.pubDesc ? (<>
            <div style={{...CARD, marginBottom: "22px"}}>
              <div style={MONO}>About the role</div>
              <p style={{margin: "10px 0 0", fontSize: "14.5px", lineHeight: "1.7", color: "var(--c-hex-d5ded7)", whiteSpace: "pre-wrap"}}>{V.pubDesc}</p>
            </div>
          </>) : null}
          <div style={{...KICKER, color: "var(--c-hex-7e9186)"}}>Apply</div>
          <p style={{margin: "0 0 20px", fontSize: "15px", lineHeight: "1.6", color: "var(--c-hex-a7b5ab)", maxWidth: "620px"}}>Tell us how to reach you, then you go straight into the Peak Sales Combine — about 20–30 minutes, all multiple choice, and you can save and return. Your résumé is uploaded inside the assessment.</p>
          <div style={{...CARD, marginBottom: "18px"}}>
            <div style={{display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: "14px"}}>
              {(V.pubFields ?? []).map((f: any, $index: number) => (<React.Fragment key={$index}>
                <div>
                  <div style={FIELD}>{f?.label}</div>
                  <input value={(f?.val) ?? ''} onChange={f?.set} placeholder={f?.ph} style={INPUT} />
                </div>
              </React.Fragment>))}
            </div>
          </div>
          <div style={{background: "var(--c-hex-0b120e)", border: "1px solid var(--c-rgba-160-190-170-13)", borderRadius: "10px", padding: "13px 15px", margin: "0 0 16px"}}>
            <div style={{fontFamily: "'JetBrains Mono',monospace", fontSize: "10px", fontWeight: "700", letterSpacing: ".12em", textTransform: "uppercase", color: "var(--c-hex-7e9186)", marginBottom: "5px"}}>{"How we review applications"}</div>
            <p style={{margin: "0", fontSize: "12.5px", color: "var(--c-hex-a7b5ab)", lineHeight: "1.6"}}>{"We use an AI tool to help us read r\u00e9sum\u00e9s and interview notes and to summarise them for the people hiring. It assists our review; it does not decide anything. Every decision about your application, at every stage, is made by a person. If you would prefer your r\u00e9sum\u00e9 not be read this way, or you need an adjustment at any point in the process, email "}<a href="mailto:careers@peaksportsmgmt.com" style={{color: "var(--c-hex-34d399)"}}>{"careers@peaksportsmgmt.com"}</a>{" and we will handle it another way."}</p>
          </div>
          <label style={{display: "flex", gap: "12px", alignItems: "flex-start", margin: "0 0 20px", cursor: "pointer"}}>
            <input type="checkbox" checked={!!(V.pubConsent)} onChange={V.togglePubConsent} style={{width: "17px", height: "17px", accentColor: "var(--c-hex-10b981)", marginTop: "2px"}} />
            <span style={{fontSize: "13px", color: "var(--c-hex-a7b5ab)", lineHeight: "1.55"}}>I consent to Peak Sports MGMT storing my details for this hiring process. I can request export or deletion of my data at any time.</span>
          </label>
          <div style={{display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap"}}>
            <button onClick={V.pubSubmit} disabled={!!(V.pubBlocked)} style={{background: V.pubBtnBg, color: "var(--c-hex-04120b)", border: "none", borderRadius: "10px", padding: "13px 26px", fontSize: "14px", fontWeight: "800", cursor: "pointer"}}>{V.pubBusy ? 'Submitting…' : 'Start my assessment'}</button>
            {V.pubMsg ? (<span style={{fontSize: "12.5px", color: "var(--c-hex-f5b84a)", lineHeight: "1.5"}}>{V.pubMsg}</span>) : null}
          </div>
        </div>
      </>) : null}
      {V.pubKind === 'apply' && V.pubDone ? (<>
        <div style={{...CARD, border: "1px solid var(--c-rgba-16-185-129-4)", maxWidth: "620px", animation: "fadeUp .4s ease both"}}>
          <div style={{...KICKER, color: "var(--c-hex-34d399)"}}>You’re in</div>
          <h1 style={H1}>Taking you to your assessment…</h1>
          <p style={{margin: "0 0 16px", fontSize: "14px", lineHeight: "1.6", color: "var(--c-hex-a7b5ab)"}}>{V.pubMsg}</p>
          <a href={V.pubLink} style={{display: "inline-block", background: "var(--c-hex-10b981)", color: "var(--c-hex-04120b)", borderRadius: "10px", padding: "12px 22px", fontSize: "13.5px", fontWeight: "800", textDecoration: "none"}}>Open my assessment now</a>
        </div>
      </>) : null}
      {V.pubKind === 'board' && V.pubOk ? (<>
        <div style={{animation: "fadeUp .4s ease both"}}>
          <div style={{display: "flex", alignItems: "flex-end", gap: "18px", flexWrap: "wrap", marginBottom: "22px"}}>
            <div style={{flex: "1"}}>
              <div style={KICKER}>Hiring pipeline</div>
              <h1 style={{...H1, margin: "0"}}>{V.pubTitle}</h1>
              <div style={{fontSize: "14px", color: "var(--c-hex-a7b5ab)", marginTop: "6px"}}>{V.pubProgram}{" · "}{V.pubTotal}{" candidate"}{V.pubTotal === 1 ? "" : "s"}</div>
            </div>
            <div style={{...MONO, textTransform: "none", letterSpacing: "0", fontSize: "11.5px"}}>{V.pubUpdated}</div>
          </div>
          <div style={{display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(200px,1fr)", gap: "12px", overflowX: "auto", paddingBottom: "8px", alignItems: "start"}}>
            {(V.pubCols ?? []).map((col: any, $index: number) => (<React.Fragment key={$index}>
              <div style={{background: "var(--c-hex-0f1611)", border: "1px solid var(--c-rgba-160-190-170-13)", borderRadius: "14px", padding: "12px", minHeight: "140px"}}>
                <div style={{display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px", padding: "2px 4px 10px"}}>
                  <span style={MONO}>{col?.name}</span>
                  <span style={{fontFamily: "'JetBrains Mono',monospace", fontSize: "11px", color: "var(--c-hex-5c6b61)"}}>{col?.n}</span>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "8px"}}>
                  {(col?.cards ?? []).map((c: any, $i2: number) => (<React.Fragment key={$i2}>
                    <div style={{background: "var(--c-hex-0b120e)", border: "1px solid var(--c-rgba-160-190-170-12)", borderRadius: "10px", padding: "10px 12px"}}>
                      <div style={{fontSize: "13.5px", fontWeight: "700"}}>{c?.name}</div>
                      {c?.sub ? (<div style={{fontSize: "11px", color: "var(--c-hex-7e9186)", marginTop: "3px"}}>{c?.sub}</div>) : null}
                      {(c?.chips ?? []).length ? (<div style={{display: "flex", gap: "5px", flexWrap: "wrap", marginTop: "7px"}}>
                        {(c?.chips ?? []).map((ch: any, $i3: number) => (<span key={$i3} style={{fontFamily: "'JetBrains Mono',monospace", fontSize: "9.5px", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--c-hex-34d399)", background: "var(--c-rgba-16-185-129-1)", border: "1px solid var(--c-rgba-16-185-129-25)", padding: "3px 7px", borderRadius: "99px"}}>{ch}</span>))}
                      </div>) : null}
                    </div>
                  </React.Fragment>))}
                </div>
              </div>
            </React.Fragment>))}
          </div>
          <p style={{margin: "18px 0 0", fontSize: "11.5px", color: "var(--c-hex-5c6b61)", lineHeight: "1.55"}}>Shared by Peak Sports MGMT. Names and stages only — assessment scores, evaluator notes, and decisions rationale stay inside the hiring team.</p>
        </div>
      </>) : null}
    </main>
  );
}

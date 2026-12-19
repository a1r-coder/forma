// First visit: pick the interface language, then confirm the Telegram account.
// Telegram already signs the person in (the Mini App's initData), so the second
// step only shows who they are and lets them continue. Shown once per device.
import { useState } from "react";
import { tg, haptic } from "./tg";
import { t, lang, LANGS, type Lang } from "./i18n";

const DONE = "forma.onboarded";
const STEP = "forma.onboard-step"; // survives the reload a language change needs

export const needsOnboarding = () => localStorage.getItem(DONE) !== "1";

const TITLE: Record<Lang, string> = { en: "Choose your language", ru: "Выберите язык", uz: "Tilni tanlang" };
const NEXT: Record<Lang, string> = { en: "Next", ru: "Далее", uz: "Keyingisi" };

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<"lang" | "account">(() => (localStorage.getItem(STEP) === "account" ? "account" : "lang"));
  const [pick, setPick] = useState<Lang>(lang);
  const [leaving, setLeaving] = useState(false);

  const next = () => {
    haptic();
    if (pick !== lang) {
      // The interface text is chosen at start-up, so reload into the new language.
      localStorage.setItem("forma.lang", pick);
      localStorage.setItem(STEP, "account");
      location.reload();
      return;
    }
    setStep("account");
  };

  const finish = () => {
    haptic("success");
    localStorage.setItem(DONE, "1");
    localStorage.removeItem(STEP);
    setLeaving(true);
    setTimeout(onDone, 320);
  };

  const user = tg?.initDataUnsafe?.user;
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ") || t("Guest");
  const initial = (user?.first_name ?? "F").slice(0, 1).toUpperCase();

  return (
    <div className={`onboard ${leaving ? "out" : ""}`}>
      <div className="onboard-dots" aria-hidden="true">
        <span className={step === "lang" ? "on" : ""} />
        <span className={step === "account" ? "on" : ""} />
      </div>

      {step === "lang" ? (
        <div className="onboard-body" key="lang">
          <div className="logo" style={{ fontSize: 56 }}>forma</div>
          <h1 className="onboard-title">{TITLE[pick]}</h1>
          <div className="onboard-list" role="radiogroup" aria-label={TITLE[pick]}>
            {LANGS.map((l) => (
              <button
                key={l.key}
                role="radio"
                aria-checked={pick === l.key}
                className={`onboard-opt ${pick === l.key ? "on" : ""}`}
                onClick={() => (haptic(), setPick(l.key))}
              >
                <span>{l.label}</span>
                <span className="onboard-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
          <button className="btn onboard-cta" onClick={next}>{NEXT[pick]}</button>
        </div>
      ) : (
        <div className="onboard-body" key="account">
          <div className="onboard-avatar">
            {user?.photo_url ? <img src={user.photo_url} alt="" /> : <span>{initial}</span>}
            <svg className="onboard-tg" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="12" fill="#2AABEE" />
              <path d="M5.4 11.8l11.3-4.4c.5-.2 1 .1.8.9l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-3 5.4-4.9c.2-.2 0-.3-.3-.1l-6.7 4.2-2.9-.9c-.6-.2-.6-.6.1-.9z" fill="#fff" />
            </svg>
          </div>
          <h1 className="onboard-title">{t("Hi, {name}", { name: user?.first_name ?? name })}</h1>
          <p className="muted" style={{ margin: "0 0 26px", fontSize: 16, lineHeight: 1.45, maxWidth: 300 }}>
            {t("You're signed in with Telegram. Your designs and orders are saved to this account.")}
          </p>
          <div className="card onboard-acct">
            <div style={{ fontWeight: 600 }}>{name}</div>
            <div className="muted" style={{ fontSize: 14 }}>{user?.username ? `@${user.username}` : t("Telegram account")}</div>
          </div>
          <button className="btn onboard-cta" onClick={finish}>{t("Continue with Telegram")}</button>
          <button className="linkbtn" onClick={() => (haptic(), setStep("lang"))}>{t("Change language")}</button>
        </div>
      )}
    </div>
  );
}

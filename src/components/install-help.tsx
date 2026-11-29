"use client";
import { useEffect, useRef, useState } from "react";
import { usePwa } from "./pwa-provider";
import { iosDevice } from "@/lib/pwa";
import { copyInvitation } from "@/lib/share-actions";
import { pwaText } from "@/lib/pwa-copy";
export function InstallHelp({ home = false }: { home?: boolean }) {
  const {
    available,
    kind,
    installing,
    message,
    instructions,
    install,
    closeInstructions,
  } = usePwa();
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement | null>(null);
  const [separate, setSeparate] = useState(false);
  const [ios, setIos] = useState(false);
  const [siteUrl, setSiteUrl] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const telegram = kind === "telegram";
  const separateAvailable = home && telegram;
  const title = separate ? pwaText("separateTitle") : pwaText("title");
  useEffect(() => {
    if (separate || (instructions && available)) {
      dialog.current?.showModal();
      heading.current?.focus({ preventScroll: true });
      if (dialog.current) dialog.current.scrollTop = 0;
    } else dialog.current?.close();
  }, [instructions, available, separate]);
  useEffect(() => () => closeInstructions(), [closeInstructions]);
  if ((!available && !separateAvailable) || (!home && telegram)) return null;
  return (
    <section
      className={home ? "home-install" : "install-help"}
      aria-label={pwaText("title")}
    >
      {available && (
        <>
          <button
            type="button"
            className={`secondary${home ? " home-install-button" : ""}`}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              install();
            }}
            disabled={installing}
            aria-busy={installing}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="12" height="18" rx="2" />
              <path d="M8 17h2m5-9h7m-3.5-3.5v7" />
            </svg>
            <span>
              {installing
                ? pwaText(telegram ? "telegramOpening" : "opening")
                : pwaText(telegram ? "telegramAdd" : home ? "add" : "install")}
            </span>
          </button>
          {telegram && <p className="hint">{pwaText("telegramHint")}</p>}
        </>
      )}
      {separateAvailable && (
        <>
          <button
            type="button"
            className="secondary home-install-button"
            onClick={(event) => {
              trigger.current = event.currentTarget;
              setSiteUrl(new URL("/events", window.location.origin).href);
              setCopyMessage("");
              setIos(iosDevice(navigator));
              setSeparate(true);
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <path d="M12 7v10m-5-5h10" />
            </svg>
            <span>{pwaText("add")}</span>
          </button>
          <p className="hint">{pwaText("separateHint")}</p>
        </>
      )}
      {message && (
        <p role="status" className="hint">
          {message}
        </p>
      )}
      <dialog
        ref={dialog}
        role="dialog"
        className="install-dialog"
        aria-labelledby={home ? "home-install-title" : "login-install-title"}
        onClose={() => {
          setSeparate(false);
          closeInstructions();
          if (trigger.current?.isConnected) trigger.current.focus();
        }}
      >
        <h2
          ref={heading}
          tabIndex={-1}
          id={home ? "home-install-title" : "login-install-title"}
        >
          {title}
        </h2>
        {separate ? (
          <>
            <p>{pwaText("separateIntro")}</p>
            {ios ? (
              <ol>
                <li>{pwaText("iosShare")}</li>
                <li>{pwaText("iosHome")}</li>
                <li>{pwaText("iosFinish")}</li>
              </ol>
            ) : (
              <p>{pwaText("separateBrowser")}</p>
            )}
            <a
              className="secondary home-install-button"
              href={siteUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                const api = (
                  window as Window & {
                    Telegram?: { WebApp?: { openLink?(url: string): void } };
                  }
                ).Telegram?.WebApp;
                if (api?.openLink) {
                  try {
                    api.openLink(siteUrl);
                    event.preventDefault();
                  } catch {
                    /* Keep the normal link as a fallback. */
                  }
                }
              }}
            >
              {pwaText("openSite")}
            </a>
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                try {
                  await copyInvitation(siteUrl, navigator.clipboard);
                  setCopyMessage(pwaText("copiedSite"));
                } catch {
                  setCopyMessage(pwaText("copySiteFailed"));
                }
              }}
            >
              {pwaText("copySite")}
            </button>
            <p className="install-site-url">{siteUrl}</p>
            {copyMessage && <p role="status">{copyMessage}</p>}
          </>
        ) : instructions === "ios" ? (
          <ol>
            <li>{pwaText("iosShare")}</li>
            <li>{pwaText("iosHome")}</li>
            <li>{pwaText("iosFinish")}</li>
          </ol>
        ) : (
          <p>{pwaText("browser")}</p>
        )}
        <p className="muted">{pwaText("account")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => dialog.current?.close()}
        >
          {pwaText("close")}
        </button>
      </dialog>
    </section>
  );
}

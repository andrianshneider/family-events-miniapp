"use client";
import { EventLocationFields } from "./event-location-fields";
import { ImageFileInput } from "./image-file-input";
import { prepareCoverImage } from "@/lib/prepare-cover-image";
import { capture, failure, telemetryHeaders } from "@/lib/analytics/client";
import { announceEventChange, watchEventChanges } from "@/lib/event-updates";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import { EventInformation } from "./event-information";
import { TimePicker } from "./time-picker";
import { useRouter } from "next/navigation";
import { eventInput } from "@/lib/validation";
import {
  emptyEventFields as empty,
  readEventForm,
  type EventFields as Fields,
  type CreateAttempt as Attempt,
} from "@/lib/event-form-state";
import { eventTypes } from "./event-presentation";
import { TelegramBack } from "./telegram-back";
import { OrganizerHeader } from "./organizer-header";
function clearSaved(storageKey: string) {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    /* Browser storage may be unavailable. */
  }
}
const groups: {
  title: string;
  fields: {
    key: keyof Fields;
    label: string;
    type?: string;
    max?: number;
    required?: boolean;
    hint?: string;
  }[];
}[] = [
  {
    title: "О событии",
    fields: [
      {
        key: "title",
        label: "Название",
        max: 80,
        required: true,
      },
      {
        key: "eventType",
        label: "Тип события",
        type: "select",
        required: true,
      },
    ],
  },
  {
    title: "Когда встречаемся",
    fields: [
      {
        key: "eventDate",
        label: "Дата",
        type: "date",
        required: true,
        hint: "Сегодня или позже",
      },
    ],
  },
  {
    title: "Время встречи",
    fields: [
      { key: "startTime", label: "Начало", type: "time" },
      {
        key: "endTime",
        label: "Окончание",
        type: "time",
        hint: "Позже начала в тот же день",
      },
    ],
  },
  {
    title: "Где встречаемся",
    fields: [
      { key: "venueName", label: "Место", max: 200 },
      {
        key: "address",
        label: "Адрес",
        max: 500,
        hint: "Введите город, улицу и дом вручную",
      },
      { key: "directions", label: "Как найти", max: 500, type: "textarea" },
    ],
  },
  {
    title: "Детали для гостей",
    fields: [
      { key: "description", label: "Описание", max: 1000, type: "textarea" },
      { key: "dressCode", label: "Дресс-код", max: 300, type: "textarea" },
    ],
  },
];
function FormSection({
  required,
  title,
  children,
}: {
  required: boolean;
  title: string;
  children: ReactNode;
}) {
  if (required)
    return (
      <section className="panel">
        <h2>{title}</h2>
        {children}
      </section>
    );
  return (
    <details className="panel form-section">
      <summary>{title}</summary>
      {children}
    </details>
  );
}
export function CreateEventScreen({
  userId,
  displayName,
  editing,
}: {
  userId: string;
  displayName: string;
  editing?: {
    id: string;
    version: number;
    fields: Fields;
    latitude: number | null;
    longitude: number | null;
  };
}) {
  const router = useRouter();
  const storageKey = editing
    ? `fe-edit-event-${editing.id}-v${editing.version}`
    : "fe-create-event-form-v1";
  const backTo = editing ? `/events/${editing.id}` : "/events";
  const loginPath =
    "/login?returnTo=" +
    encodeURIComponent(editing ? `/events/${editing.id}/edit` : "/events/new");
  const removeSaved = useCallback(() => clearSaved(storageKey), [storageKey]);
  const [fields, setFields] = useState(empty);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const attemptRef = useRef<Attempt | null>(null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [locallySaved, setLocallySaved] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const form = useRef<HTMLFormElement>(null);
  function focusField(key: string) {
    requestAnimationFrame(() => {
      const field = form.current?.querySelector<HTMLElement>(`[id="${key}"]`);
      const section = field?.closest("details");
      if (section) section.open = true;
      field?.focus();
      field?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }
  const analyticsForm = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelSource = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const uploadBusy = useRef(false);
  const allowExit = useRef(false);
  const fieldsRef = useRef(fields);
  const persist = useCallback(
    (value: Fields, request: Attempt | null) => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            userId,
            fields: value,
            attempt: request,
            savedAt: Date.now(),
          }),
        );
        return true;
      } catch {
        return false;
        /* The current form remains in memory when browser storage is unavailable. */
      }
    },
    [userId, storageKey],
  );
  useEffect(() => {
    let value = editing?.fields ?? {
      ...empty,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    };
    let savedAttempt: Attempt | null = null;
    try {
      const saved = readEventForm(localStorage.getItem(storageKey), userId);
      if (saved) {
        value = saved.fields;
        savedAttempt = saved.attempt;
      } else removeSaved();
    } catch {
      removeSaved();
    }
    // Initialize from the browser's temporary, account-bound form store after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFields(value);
    fieldsRef.current = value;
    setAttempt(savedAttempt);
    attemptRef.current = savedAttempt;
    setReady(true);
    heading.current?.focus();
    setOnline(navigator.onLine);
    const network = () => setOnline(navigator.onLine);
    let restoring = false;
    const restore = async () => {
      if (
        document.visibilityState !== "visible" ||
        restoring ||
        busy.current ||
        uploadBusy.current
      )
        return;
      restoring = true;
      try {
        const response = await fetch("/api/v1/me", {
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
        if (response.status === 401) {
          persist(fieldsRef.current, attemptRef.current);
          allowExit.current = true;
          window.location.assign(
            new URL(loginPath, window.location.origin).href,
          );
        } else if (response.ok && (await response.json()).data.id !== userId) {
          removeSaved();
          allowExit.current = true;
          window.location.replace("/events");
        } else if (response.ok && editing) {
          const current = await fetch(`/api/v1/events/${editing.id}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          });
          if (current.status === 404) {
            removeSaved();
            allowExit.current = true;
            setUnavailable(true);
          } else if (current.status === 401) {
            persist(fieldsRef.current, attemptRef.current);
            allowExit.current = true;
            window.location.replace(loginPath);
          } else if (
            current.ok &&
            (await current.json()).data.version !== editing.version
          ) {
            setError(
              "Событие изменилось в другой вкладке. Ваш ввод остаётся в форме. Скопируйте его перед загрузкой актуальных сведений.",
            );
          }
        }
      } catch {
        /* Offline editing remains available; mutations recheck the session. */
      } finally {
        restoring = false;
      }
    };
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    document.addEventListener("visibilitychange", restore);
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) void restore();
    };
    window.addEventListener("pageshow", show);
    window.addEventListener("online", restore);
    const stopWatching = watchEventChanges(() => void restore());
    const interval = editing
      ? window.setInterval(() => void restore(), 30000)
      : null;
    return () => {
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      document.removeEventListener("visibilitychange", restore);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("online", restore);
      if (interval) window.clearInterval(interval);
      stopWatching();
    };
  }, [userId, persist, editing, loginPath, removeSaved, storageKey]);
  const dirty = Object.entries(fields).some(([key, value]) =>
    editing
      ? value !== editing.fields[key as keyof Fields]
      : key !== "timezone" && value !== "",
  );
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (dirty && !allowExit.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  function change(key: keyof Fields, value: string) {
    if (!editing && !analyticsForm.current) {
      analyticsForm.current = crypto.randomUUID();
      void capture("event_creation_started", {
        form_instance_id: analyticsForm.current,
      });
    }
    const next = { ...fieldsRef.current, [key]: value };
    fieldsRef.current = next;
    setFields(next);
    setLocallySaved(persist(next, attempt));
    setFieldErrors((current) => ({ ...current, [key]: [] }));
  }
  function leave() {
    if (busy.current || uploadBusy.current) return;
    const locationDialog = document.querySelector<HTMLDialogElement>(
      ".location-dialog[open]",
    );
    if (locationDialog) {
      locationDialog.close();
      return;
    }
    if (dialog.current?.open) return;
    if (attempt) {
      setError(
        "Результат сохранения пока неизвестен. Сначала проверьте результат, чтобы исключить повторную отправку.",
      );
      return;
    }
    if (dirty) {
      cancelSource.current = document.activeElement as HTMLElement;
      dialog.current?.showModal();
    } else router.push(backTo);
  }
  function requireLogin() {
    persist(fieldsRef.current, attempt);
    allowExit.current = true;
    window.location.assign(new URL(loginPath, window.location.origin).href);
  }
  async function csrfToken() {
    const profile = await fetch("/api/v1/me", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (profile.status === 401) {
      requireLogin();
      throw Error("Войдите снова, чтобы продолжить.");
    }
    if (!profile.ok)
      throw Error(
        "Не удалось проверить вход. Проверьте соединение и попробуйте снова.",
      );
    if ((await profile.json()).data.id !== userId) {
      removeSaved();
      window.location.replace("/events");
      throw Error("Аккаунт изменился. Откройте новую форму.");
    }
    const response = await fetch("/api/auth/csrf", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401) {
      requireLogin();
      throw Error("Войдите снова, чтобы продолжить.");
    }
    if (!response.ok)
      throw Error(
        "Не удалось проверить вход. Проверьте соединение и попробуйте снова.",
      );
    return (await response.json()).data.csrfToken as string;
  }
  async function upload(file: File | undefined) {
    if (!file || busy.current || uploadBusy.current || attempt) return;
    setCoverError("");
    uploadBusy.current = true;
    setUploading(true);
    try {
      file = await prepareCoverImage(file);
      const csrf = await csrfToken();
      const prepare = await fetch("/api/v1/media/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ mimeType: file.type, byteSize: file.size }),
        signal: AbortSignal.timeout(15000),
      });
      const prepared = await prepare.json();
      if (prepare.status === 401) requireLogin();
      if (!prepare.ok)
        throw Error(
          prepared.error?.message ?? "Не удалось подготовить загрузку.",
        );
      const sent = await fetch(prepared.data.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type, "x-upsert": "false" },
        body: file,
        signal: AbortSignal.timeout(60000),
      });
      if (!sent.ok)
        throw Error("Не удалось загрузить изображение. Повторите выбор.");
      const complete = await fetch(
        `/api/v1/media/${prepared.data.assetId}/complete`,
        {
          method: "POST",
          headers: { "x-csrf-token": csrf },
          signal: AbortSignal.timeout(60000),
        },
      );
      const result = await complete.json();
      if (complete.status === 401) requireLogin();
      if (!complete.ok)
        throw Error(
          result.error?.message ?? "Не удалось обработать изображение.",
        );
      change("coverAssetId", result.data.assetId);
    } catch (caught) {
      setCoverError(
        caught instanceof Error && caught.name === "Error"
          ? caught.message
          : "Не удалось загрузить обложку. Проверьте соединение и повторите выбор.",
      );
    } finally {
      uploadBusy.current = false;
      setUploading(false);
    }
  }
  async function submit() {
    if (busy.current || uploadBusy.current || !online) return;
    setError("");
    setFieldErrors({});
    let current = attempt;
    let analyticsFailed = false;
    if (!current) {
      const payload = {
        ...fields,
        startTime: fields.startTime || null,
        endTime: fields.endTime || null,
        coverAssetId: fields.coverAssetId || null,
        latitude: fields.latitude ? Number(fields.latitude) : null,
        longitude: fields.longitude ? Number(fields.longitude) : null,
      };
      const parsed = eventInput.safeParse(payload);
      if (!parsed.success) {
        if (!editing)
          failure("event_create", crypto.randomUUID(), undefined, {
            code: "VALIDATION_ERROR",
          });
        const errors: Record<string, string[]> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0]);
          errors[key] = [
            key === "title"
              ? "Введите название от 3 до 80 символов."
              : key === "eventType"
                ? "Выберите тип события."
                : key === "eventDate"
                  ? "Выберите дату."
                  : key === "endTime"
                    ? "Окончание должно быть позже начала в тот же день."
                    : "Проверьте значение поля.",
          ];
        }
        setFieldErrors(errors);
        focusField(Object.keys(errors)[0]);
        return;
      }
      current = { key: crypto.randomUUID(), payload: parsed.data };
    }
    busy.current = true;
    setPending(true);
    try {
      const csrf = await csrfToken();
      setAttempt(current);
      attemptRef.current = current;
      persist(fields, current);
      const response = await fetch(
        editing ? `/api/v1/events/${editing.id}` : "/api/v1/events",
        {
          method: editing ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": csrf,
            "idempotency-key": current.key,
            ...telemetryHeaders(
              current.key,
              analyticsForm.current ?? undefined,
            ),
          },
          body: JSON.stringify(
            editing
              ? {
                  expectedVersion: editing.version,
                  fields: current.payload,
                }
              : current.payload,
          ),
          signal: AbortSignal.timeout(20000),
        },
      );
      const result = await response.json();
      if (!response.ok && !editing) {
        analyticsFailed = true;
        failure("event_create", current.key, undefined, {
          code: result.error?.code,
        });
      }
      if (response.status === 401) {
        persist(fields, current);
        allowExit.current = true;
        window.location.assign(new URL(loginPath, window.location.origin).href);
        return;
      }
      if (!response.ok) {
        if (editing && response.status === 404) {
          removeSaved();
          allowExit.current = true;
          setUnavailable(true);
          return;
        }
        if (
          [403, 404, 422, 429].includes(response.status) ||
          (editing &&
            response.status === 409 &&
            result.error?.code === "VERSION_CONFLICT")
        ) {
          setAttempt(null);
          attemptRef.current = null;
          persist(fields, null);
        }
        const errors =
          result.error?.fieldErrors ??
          (result.error?.code === "EVENT_DATE_IN_PAST"
            ? { eventDate: [result.error.message] }
            : {});
        setFieldErrors(errors);
        focusField(Object.keys(errors)[0]);
        throw Error(
          result.error?.message ??
            "Не удалось сохранить событие. Повторите проверку.",
        );
      }
      removeSaved();
      allowExit.current = true;
      announceEventChange();
      window.location.replace(
        editing &&
          result.data.changeId &&
          result.data.notificationRecipientsCount > 0
          ? `/events/${result.data.id}/changes/${result.data.changeId}`
          : `/events/${result.data.id}?${editing ? "updated" : "created"}=1`,
      );
    } catch (caught) {
      if (!editing && !analyticsFailed)
        failure(
          "event_create",
          current?.key ?? crypto.randomUUID(),
          undefined,
          caught,
        );
      setError(
        caught instanceof Error && caught.name === "Error"
          ? caught.message
          : "Сохранение пока не подтверждено. Нажмите «Проверить сохранение»: повторная проверка не создаст дубликат.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  if (unavailable)
    return (
      <main className="shell">
        <h1>Событие недоступно</h1>
        <p>Оно удалено или у вас нет доступа.</p>
        <button className="secondary" onClick={() => router.push("/events")}>
          Мои события
        </button>
      </main>
    );
  const locked = pending || !!attempt;
  const cover = fields.coverAssetId
    ? `/api/v1/media/${fields.coverAssetId}`
    : null;
  const previewEvent = {
    publicId: "preview",
    title: fields.title || "Название события",
    eventType: fields.eventType,
    eventDate: fields.eventDate,
    startTime: fields.startTime || null,
    endTime: fields.endTime || null,
    timezone: fields.timezone,
    isPast: false,
    venueName: fields.venueName || null,
    address: fields.address || null,
    directions: fields.directions || null,
    description: fields.description || null,
    dressCode: fields.dressCode || null,
    coverUrl: cover || null,
    routeUrl: null,
    version: 0,
  };
  return (
    <main className="shell event-shell">
      <TelegramBack onBack={leave} warnBeforeClose={dirty || !!attempt} />
      <OrganizerHeader displayName={displayName} />
      <button
        className="text-button back"
        onClick={leave}
        disabled={pending || uploading}
      >
        {editing ? "← Моё событие" : "← Мои события"}
      </button>
      <div className="create-heading-row">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {editing ? "Редактировать событие" : "Создать событие"}
          </h1>
          <p className="muted">
            {editing
              ? "Измените сведения и сохраните результат."
              : "Соберите близких в один день."}
            <br />
            Обязательно только название, тип и дата.
          </p>
        </div>
        {
          <div className="create-heading-cover">
            <label
              className={`create-cover-picker${locked || uploading || !online || !ready ? " is-disabled" : ""}`}
            >
              {cover ? (
                <Image
                  unoptimized
                  width={300}
                  height={400}
                  src={cover}
                  alt="Обложка события"
                />
              ) : (
                <span aria-hidden="true">＋</span>
              )}
              <ImageFileInput
                aria-label={
                  cover ? "Сменить обложку события" : "Добавить обложку события"
                }
                aria-describedby="create-cover-hint"
                disabled={locked || uploading || !online || !ready}
                onChange={(event) => {
                  void upload(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            <p className="hint" id="create-cover-hint">
              {uploading
                ? "Подготавливаем…"
                : cover
                  ? "Нажмите, чтобы сменить"
                  : "Добавить обложку"}
            </p>
            {cover && (
              <button
                type="button"
                className="text-button"
                disabled={locked || uploading}
                onClick={() => {
                  setCoverError("");
                  change("coverAssetId", "");
                }}
              >
                Удалить
              </button>
            )}
          </div>
        }
      </div>
      {
        <>
          {coverError && (
            <p role="alert" className="error">
              {coverError}
            </p>
          )}
          {fieldErrors.coverAssetId?.length ? (
            <p role="alert" className="error">
              {fieldErrors.coverAssetId[0]}
            </p>
          ) : null}
        </>
      }
      {locallySaved !== null && (
        <p className="hint" role="status">
          {locallySaved
            ? "Черновик сохранён на этом устройстве на один час."
            : "Черновик не удалось сохранить на устройстве. Пока страница открыта, ввод остаётся в форме."}
        </p>
      )}
      {!online && (
        <p role="status" className="notice">
          Нет соединения. Можно продолжать заполнять форму; отправка станет
          доступна после подключения.
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {editing && error && (
        <details className="panel">
          <summary>Посмотреть и скопировать мой ввод</summary>
          <textarea
            aria-label="Мой несохранённый ввод"
            readOnly
            rows={12}
            value={JSON.stringify(fields, null, 2)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </details>
      )}
      {editing && error && (
        <button
          className="secondary"
          disabled={pending || uploading}
          onClick={() => {
            if (attempt) {
              setError("Сначала нажмите «Проверить сохранение».");
              return;
            }
            if (
              !window.confirm(
                "Загрузить актуальную версию? Несохранённые изменения будут потеряны.",
              )
            )
              return;
            removeSaved();
            allowExit.current = true;
            window.location.reload();
          }}
        >
          Загрузить актуальную версию
        </button>
      )}
      {attempt && !pending && (
        <p className="notice" role="status">
          Сначала проверим результат предыдущего запроса. Изменение формы
          временно недоступно, чтобы безопасно проверить сохранение.
        </p>
      )}
      <form
        ref={form}
        id="create-event"
        className="event-layout"
        noValidate
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="form-panels">
          {groups.map((group, index) => (
            <FormSection
              key={group.title}
              required={index < 2}
              title={group.title}
            >
              {index === 3 && (
                <EventLocationFields
                  fields={fields}
                  disabled={locked || !ready}
                  errors={fieldErrors}
                  onChange={(patch) => {
                    const next = { ...fieldsRef.current, ...patch };
                    fieldsRef.current = next;
                    setFields(next);
                    setLocallySaved(persist(next, attempt));
                    setFieldErrors((current) => ({
                      ...current,
                      venueName: [],
                      address: [],
                      latitude: [],
                      longitude: [],
                    }));
                  }}
                />
              )}
              {group.fields
                .filter(
                  (field) =>
                    field.key !== "venueName" && field.key !== "address",
                )
                .map((field) => (
                  <div className="field" key={field.key}>
                    <div className="label-row">
                      <label htmlFor={field.key}>
                        {field.label}
                        {field.required ? " *" : ""}
                      </label>
                      <span className="hint" hidden={field.type === "time"}>
                        {field.max
                          ? `${fields[field.key].length} / ${field.max}`
                          : field.required
                            ? "Обязательно"
                            : "Необязательно"}
                      </span>
                    </div>
                    {field.type === "select" ? (
                      <select
                        id={field.key}
                        name={field.key}
                        value={fields[field.key]}
                        required={field.required}
                        disabled={locked || !ready}
                        aria-invalid={!!fieldErrors[field.key]?.length}
                        aria-describedby={`${field.key}-hint ${field.key}-error`}
                        onChange={(event) =>
                          change(field.key, event.target.value)
                        }
                      >
                        <option value="">Выберите тип</option>
                        {Object.entries(eventTypes).map(([key, label]) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    ) : field.type === "time" ? (
                      <TimePicker
                        id={field.key}
                        label={field.label}
                        value={fields[field.key]}
                        onChange={(value) => change(field.key, value)}
                        disabled={locked || !ready}
                        invalid={!!fieldErrors[field.key]?.length}
                        describedBy={`${field.key}-hint ${field.key}-error`}
                      />
                    ) : field.type === "textarea" ? (
                      <textarea
                        id={field.key}
                        name={field.key}
                        rows={3}
                        value={fields[field.key]}
                        maxLength={field.max}
                        disabled={locked || !ready}
                        aria-invalid={!!fieldErrors[field.key]?.length}
                        aria-describedby={`${field.key}-hint ${field.key}-error`}
                        onChange={(event) =>
                          change(field.key, event.target.value)
                        }
                      />
                    ) : (
                      <input
                        id={field.key}
                        name={field.key}
                        type={field.type ?? "text"}
                        value={fields[field.key]}
                        maxLength={field.max}
                        required={field.required}
                        disabled={locked || !ready}
                        aria-invalid={!!fieldErrors[field.key]?.length}
                        aria-describedby={`${field.key}-hint ${field.key}-error`}
                        onChange={(event) =>
                          change(field.key, event.target.value)
                        }
                      />
                    )}
                    <p id={`${field.key}-hint`} className="hint">
                      {editing && field.key === "eventDate"
                        ? "Можно редактировать и прошедшее событие"
                        : field.hint}
                    </p>
                    <p id={`${field.key}-error`} className="error">
                      {fieldErrors[field.key]?.[0]}
                    </p>
                  </div>
                ))}
              {index === 2 && (
                <p className="timezone">
                  Часовой пояс: {fields.timezone}. Время сохраняется в этом
                  часовом поясе.
                </p>
              )}
            </FormSection>
          ))}
        </div>
        <details className="panel event-preview">
          <summary>Предпросмотр приглашения</summary>
          <EventInformation event={previewEvent} part="summary" preview />
          <section className="notice" aria-label="Образец блока ответа">
            <h2>Вы придёте?</h2>
            <p>Буду · Не буду · Пока не знаю</p>
            <p className="hint">
              Гости смогут ответить в приглашении после создания события.
            </p>
          </section>
          <EventInformation event={previewEvent} part="address" preview />
          <EventInformation event={previewEvent} part="details" preview />
          <p className="hint">
            После создания отправьте гостям ссылку на приглашение. Обложка в
            приглашении показана в широком формате: видна центральная часть
            исходного фото 3:4.
          </p>
        </details>
      </form>
      <footer className="form-footer">
        <button
          type="button"
          className="secondary"
          onClick={leave}
          disabled={pending || uploading}
        >
          Отмена
        </button>
        <button
          type="submit"
          form="create-event"
          className="primary"
          disabled={
            !ready ||
            !online ||
            pending ||
            uploading ||
            (!attempt &&
              (fields.title.trim().length < 3 ||
                !fields.eventType ||
                !fields.eventDate))
          }
        >
          {pending
            ? editing
              ? "Сохраняем изменения…"
              : "Создаём событие…"
            : attempt
              ? editing
                ? "Проверить сохранение"
                : "Проверить создание"
              : editing
                ? "Сохранить изменения"
                : "Создать событие"}
        </button>
      </footer>
      <dialog
        ref={dialog}
        aria-labelledby="cancel-title"
        onClose={() => cancelSource.current?.focus()}
      >
        <h2 id="cancel-title">Выйти из формы?</h2>
        <p>Введённые данные не сохранятся. Можно вернуться и продолжить.</p>
        <button
          className="primary"
          autoFocus
          onClick={() => dialog.current?.close()}
        >
          {editing ? "Продолжить редактирование" : "Продолжить создание"}
        </button>
        <button
          className="secondary"
          onClick={() => {
            removeSaved();
            allowExit.current = true;
            router.push(backTo);
          }}
        >
          Выйти без сохранения
        </button>
      </dialog>
    </main>
  );
}

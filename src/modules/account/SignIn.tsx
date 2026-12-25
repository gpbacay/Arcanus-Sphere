"use client";

// The door: signing in, and making an account. One question at a time on a wide card, as Google's does it: who, then the
// password; or about you, then how you'll sign in. An account that asked to be remembered here is named, so coming back is
// only the password; with several, you pick one. An account that didn't is never named, and a username nobody has goes on
// to the password like any other: nothing on this page says who has an account here (local.ts).
import { ChevronDown, CircleAlert, UserRoundPlus } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { Logo } from "@/shared/ui/logo";
import { Sky } from "@/shared/ui/sky";
import { GENDERS, passwordError, remember, rememberedAccounts, usernameError, type Gender, type User } from "./local";
import { enter } from "./session";
import "./signin.css";

type Step = "choose" | "username" | "password" | "about" | "make";
type Errors = Partial<Record<"username" | "password" | "confirm" | "gender" | "form", string>>;

const MAKING = (step: Step) => step === "about" || step === "make";
/** The landing page, loaded whole and not through Next's router: the models that began loading behind this form stop. */
const MORE = [
  { href: "/", label: "About Arcanus" },
  { href: "/#offline", label: "How it works offline" },
  { href: "/#faq", label: "FAQ" },
];
const NO_RESET = "It can't be reset: it is kept only on this device, and nobody else knows it. You can still make a new account.";

/** What is wrong with a field, or a word about it, under it. */
function Under({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  if (error)
    return (
      <span id={id} className="signin-error" role="alert">
        <CircleAlert size={16} aria-hidden />
        {error}
      </span>
    );
  return hint ? (
    <span id={id} className="signin-hint">
      {hint}
    </span>
  ) : null;
}

/** A field whose label stands in it, and moves up to its edge once there is something to read there. */
function Field({ label, error, hint, ref, ...input }: { label: string; error?: string; hint?: ReactNode; ref?: Ref<HTMLInputElement> } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="signin-field" data-bad={!!error || undefined}>
      <input {...input} ref={ref} id={id} placeholder=" " aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${id}-under` : undefined} />
      <label htmlFor={id}>{label}</label>
      <Under id={`${id}-under`} error={error} hint={hint} />
    </div>
  );
}

const Face = ({ of }: { of: string }) => (
  <span className="signin-face" aria-hidden>
    {of.trim().charAt(0).toUpperCase()}
  </span>
);

export function SignIn() {
  const id = useId();
  // Only ever drawn in the browser (Gate waits for `ready`), so all of this can be read as it starts.
  const [known] = useState<User[]>(rememberedAccounts);
  const [step, setStep] = useState<Step>(() => (location.pathname === "/signup" ? "about" : known.length > 1 ? "choose" : known.length ? "password" : "username"));
  const [back, setBack] = useState(false); // the step before was a later one: this one comes in from the other side
  const [username, setUsername] = useState(() => (known.length === 1 ? known[0].username : ""));
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender | null>(null); // null: not chosen yet
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shown, setShown] = useState(false);
  const [keep, setKeep] = useState(known.length === 1);
  const [forgot, setForgot] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);
  const usernameField = useRef<HTMLInputElement>(null);
  const genderField = useRef<HTMLSelectElement>(null);

  const making = MAKING(step);
  const who = known.find((u) => u.username === username.trim().toLowerCase());

  // The address and the tab say which it is, where the page is one of the two (the AR page has this door as well).
  useEffect(() => {
    if (!/^\/(?:login|signup)$/.test(location.pathname)) return;
    const path = making ? "/signup" : "/login";
    if (location.pathname !== path) history.replaceState(null, "", path);
    document.title = `${making ? "Create an account" : "Sign in"} | Arcanus`;
  }, [making]);

  function go(to: Step, { backward = false } = {}) {
    setBack(backward);
    setErrors({});
    setPassword("");
    setConfirm("");
    setShown(false);
    setForgot(false);
    setStep(to);
  }
  function pick(user: User) {
    setUsername(user.username);
    setKeep(true);
    go("password");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (step === "username") {
      if (!username.trim()) return setErrors({ username: "Enter your username." });
      setKeep(!!who);
      return go("password");
    }
    if (step === "about") {
      if (gender !== null) return go("make");
      setErrors({ gender: "Choose one. Prefer not to say is a choice too." });
      return genderField.current?.focus();
    }
    const found: Errors =
      step === "make"
        ? { username: usernameError(username), password: passwordError(password), confirm: !passwordError(password) && confirm !== password ? "The two passwords aren't the same." : "" }
        : { password: password ? "" : "Enter your password." };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    setPending(true);
    const wrong = await enter(making, { username, password, name, gender: gender ?? "", remember: keep }).catch(() => "This browser could not save the account. Check that site storage is allowed.");
    if (!wrong) return remember(username, making || keep); // in: the gate opens
    setPending(false);
    if (making) {
      const taken = /username/i.test(wrong);
      setErrors(taken ? { username: wrong } : { form: wrong });
      if (taken) usernameField.current?.focus();
    } else {
      setErrors({ password: wrong });
      passwordField.current?.focus();
      passwordField.current?.select();
    }
  }

  const title = { choose: "Choose an account", username: "Sign in", password: who ? `Hi, ${who.name.split(/\s+/)[0]}` : "Welcome", about: "Create an account", make: "How you'll sign in" }[step];
  const words = {
    choose: "to continue to Arcanus",
    username: "to continue to Arcanus on this device",
    password: "",
    about: "It starts with its own memory, files and conversations. First, a little about you.",
    make: "A username and a password for this device. Keep the password somewhere safe: nobody can reset it.",
  }[step];
  const showPassword = (
    <label className="signin-check">
      <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
      Show password
    </label>
  );

  return (
    <main className="signin">
      <Sky />
      <div className="signin-door">
        <form className="signin-pane" onSubmit={submit} noValidate aria-labelledby={`${id}-title`} aria-busy={pending}>
          {pending ? <span className="signin-busy" aria-hidden /> : null}
          <div className="signin-words">
            <Logo size={44} />
            <div key={step} className="signin-step" data-back={back || undefined}>
              <h1 id={`${id}-title`}>{title}</h1>
              {words ? <p>{words}</p> : null}
              {step === "password" ? (
                <button type="button" className="signin-who" title="Use another account" onClick={() => go(known.length ? "choose" : "username", { backward: true })}>
                  <Face of={who?.name ?? username} />
                  <span className="truncate">{username.trim()}</span>
                  <ChevronDown size={18} aria-hidden />
                  <span className="sr-only">, use another account</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="signin-ask">
            <div key={step} className="signin-step" data-back={back || undefined}>
              {step === "choose" ? (
                <ul className="signin-accounts">
                  {known.map((u) => (
                    <li key={u.id}>
                      <button type="button" onClick={() => pick(u)}>
                        <Face of={u.name} />
                        <span>
                          <strong className="truncate">{u.name}</strong>
                          <span className="truncate">{u.username}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type="button" onClick={() => (setUsername(""), go("username"))}>
                      <span className="signin-face" data-quiet aria-hidden>
                        <UserRoundPlus size={18} />
                      </span>
                      <span>
                        <strong>Use another account</strong>
                      </span>
                    </button>
                  </li>
                </ul>
              ) : null}

              {step === "username" ? (
                <>
                  <Field label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={username} error={errors.username} onChange={(e) => setUsername(e.target.value)} />
                  <p className="signin-note">Accounts are kept in this browser and work offline. Nothing is sent anywhere.</p>
                </>
              ) : null}

              {step === "password" ? (
                <>
                  {/* For a password manager, which files the password under it. */}
                  <input className="sr-only" name="username" autoComplete="username" value={username} readOnly tabIndex={-1} aria-hidden />
                  <Field ref={passwordField} label="Password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" autoFocus value={password} error={errors.password} onChange={(e) => setPassword(e.target.value)} />
                  <div className="signin-checks">
                    {showPassword}
                    <label className="signin-check">
                      <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                      Remember me on this device
                    </label>
                  </div>
                  {forgot ? (
                    <p className="signin-note" role="status">
                      {NO_RESET}
                    </p>
                  ) : null}
                </>
              ) : null}

              {step === "about" ? (
                <>
                  <Field label="Name (optional)" name="name" autoComplete="name" maxLength={60} autoFocus value={name} hint="What Arcanus calls you" onChange={(e) => setName(e.target.value)} />
                  <div className="signin-field" data-bad={!!errors.gender || undefined} data-empty={gender === null || undefined}>
                    <select ref={genderField} id={`${id}-gender`} name="gender" autoComplete="sex" value={gender === null ? "choose" : gender || "unsaid"} aria-invalid={!!errors.gender || undefined} aria-describedby={`${id}-gender-under`} onChange={(e) => (setGender(e.target.value === "unsaid" ? "" : (e.target.value as Gender)), setErrors({}))}>
                      <option value="choose" disabled hidden />
                      {GENDERS.map((g) => (
                        <option key={g.label} value={g.value || "unsaid"}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                    <label htmlFor={`${id}-gender`}>Gender</label>
                    <Under id={`${id}-gender-under`} error={errors.gender} hint="So Arcanus can call you Sir or Ma'am" />
                  </div>
                </>
              ) : null}

              {step === "make" ? (
                <>
                  <Field ref={usernameField} label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={username} error={errors.username} hint="3 to 32 letters, numbers, dots, dashes or underscores" onChange={(e) => setUsername(e.target.value)} />
                  <Field label="Password" name="password" type={shown ? "text" : "password"} autoComplete="new-password" value={password} error={errors.password} hint="At least 8 characters" onChange={(e) => setPassword(e.target.value)} />
                  <Field label="Confirm password" name="confirm" type={shown ? "text" : "password"} autoComplete="new-password" value={confirm} error={errors.confirm} onChange={(e) => setConfirm(e.target.value)} />
                  <div className="signin-checks">{showPassword}</div>
                </>
              ) : null}
              <Under id={`${id}-form`} error={errors.form} />
            </div>

            <div className="signin-actions">
              {step === "password" ? (
                <button type="button" className="btn" aria-expanded={forgot} onClick={() => setForgot((v) => !v)}>
                  Forgot password?
                </button>
              ) : step === "make" ? (
                <button type="button" className="btn" onClick={() => go("about", { backward: true })}>
                  Back
                </button>
              ) : (
                <span className="signin-switch">
                  <button type="button" className="btn" onClick={() => (making ? go(known.length ? "choose" : "username", { backward: true }) : go("about"))}>
                    {making ? "Sign in instead" : "Create account"}
                  </button>
                </span>
              )}
              {step === "choose" ? null : (
                <button type="submit" className="btn btn-primary" disabled={pending}>
                  {step === "password" ? "Sign in" : step === "make" ? "Create account" : "Next"}
                </button>
              )}
            </div>
          </div>
        </form>
        <nav className="signin-foot" aria-label="Arcanus">
          {MORE.map(({ href, label }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
      </div>
    </main>
  );
}

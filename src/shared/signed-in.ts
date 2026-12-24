// Whether someone is signed in on this device, for the front page: "/" is Arcanus for them and the landing page for
// everyone else, and it has to know before it loads either. So the key lives here, apart from the account module, which
// brings its password hashing with it (modules/account/local.ts keeps who it is under this key, and checks it).
export const SESSION_KEY = "arcanus_session_v1";

export function signedIn() {
  try {
    return (sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY)) !== null;
  } catch {
    return false; // storage blocked: nobody can be
  }
}

/** The same question, asked by the page's HTML before it is first drawn: the landing page is never flashed at someone
 *  signed in (landing.css hides it under this mark). */
export const MARK_SIGNED_IN = `try{if(sessionStorage.getItem("${SESSION_KEY}")||localStorage.getItem("${SESSION_KEY}"))document.documentElement.dataset.signedIn=""}catch{}`;

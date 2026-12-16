// Public API of the account module: local accounts on this device, the sign-in gate, and whose data is in scope.
export { Gate } from "./Gate";
export { GENDERS, passwordError, scopedHome, scopedKey, type Gender, type User } from "./local";
export { account, saveAccount, signOut } from "./session";

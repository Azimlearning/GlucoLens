import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User as FirebaseUser } from "firebase/auth"
import { FirebaseError } from "firebase/app"
import { auth } from "@/lib/firebase"
import { api, getErrorMessage, getErrorStatus } from "@/lib/api"
import { queryCache } from "@/lib/queryCache"
import type { AppUser } from "@/lib/types"

interface AuthContextValue {
  /** Signed-in user with role, or null. */
  user: AppUser | null
  firebaseUser: FirebaseUser | null
  /** True until the first auth state (and the user's role) is known. */
  loading: boolean
  /** Problem loading the user's account (e.g. no users/{uid} doc), or null. */
  error: string | null
  /** Signs in and resolves with the loaded user (role included). Throws a friendly Error on failure. */
  login: (email: string, password: string) => Promise<AppUser>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Map Firebase Auth error codes to messages a patient can act on. */
export function authErrorMessage(err: unknown): string {
  const code = err instanceof FirebaseError ? err.code : ""
  switch (code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Please check and try again."
    case "auth/invalid-email":
      return "Please enter a valid email address."
    case "auth/user-disabled":
      return "This account has been disabled. Contact your clinic for help."
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a minute and try again."
    case "auth/network-request-failed":
      return "Can't reach the sign-in service. Check your connection and try again."
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
      return "Sign-in isn't configured on this device (Firebase API key missing)."
    default:
      if (err instanceof Error && err.message && !code) return err.message
      return "Sign-in failed. Please try again."
  }
}

function resolveName(fbUser: FirebaseUser, ...candidates: unknown[]): string {
  for (const c of candidates) if (typeof c === "string" && c.trim()) return c.trim()
  return fbUser.displayName || (fbUser.email ? fbUser.email.split("@")[0] : "GlucoLens user")
}

/**
 * Load the signed-in user's profile (role + name) from the backend: GET /patients/{uid}
 * allows self-access for both roles. The browser never reads Firestore directly
 * (client rules deny it), so sign-in doesn't depend on client rules.
 */
async function loadFromBackend(fbUser: FirebaseUser): Promise<AppUser> {
  const { user } = await api.getPatient(fbUser.uid)
  if (user.role !== "patient" && user.role !== "dietitian") {
    throw new AccountError("Your account has no role assigned. Please contact your clinic.")
  }
  return { uid: fbUser.uid, role: user.role, name: resolveName(fbUser, user.name), email: fbUser.email ?? user.email ?? "" }
}

async function loadAppUser(fbUser: FirebaseUser): Promise<AppUser> {
  try {
    return await loadFromBackend(fbUser)
  } catch (err) {
    if (err instanceof AccountError) throw err
    if (getErrorStatus(err) === 404) throw new AccountError("Your account isn't set up yet. Please contact your clinic.")
    throw new Error(getErrorMessage(err, "We couldn't load your account. Check your connection and try again."))
  }
}

/** Thrown when the account itself is the problem, so the user must be signed out (not a passing outage). */
class AccountError extends Error {}

// Name and role only, so a returning user isn't held on the loading screen by a slow or busy server.
// Not a permission: the API checks the role on every request.
const KNOWN_USER_KEY = "glucolens.account"

function readKnownUser(uid: string): AppUser | null {
  try {
    const known = JSON.parse(window.localStorage.getItem(KNOWN_USER_KEY) ?? "null") as AppUser | null
    return known?.uid === uid && (known.role === "patient" || known.role === "dietitian") ? known : null
  } catch {
    return null
  }
}

function saveKnownUser(user: AppUser | null): void {
  try {
    if (user) window.localStorage.setItem(KNOWN_USER_KEY, JSON.stringify(user))
    else window.localStorage.removeItem(KNOWN_USER_KEY)
  } catch {
    /* private mode: only costs a slower start */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [user, setUser] = useState<AppUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Each auth change bumps this; stale async profile loads are discarded.
  const generation = useRef(0)
  // Lets login() await the profile load triggered by onAuthStateChanged.
  const pending = useRef<{ resolve: (u: AppUser) => void; reject: (e: unknown) => void } | null>(null)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      const gen = ++generation.current
      setFirebaseUser(fbUser)
      queryCache.clear()
      if (!fbUser) {
        saveKnownUser(null)
        setUser(null)
        setLoading(false)
        return
      }
      const known = readKnownUser(fbUser.uid)
      if (known) {
        setUser(known)
        setError(null)
        pending.current?.resolve(known)
        pending.current = null
      }
      setLoading(!known)
      try {
        const appUser = await loadAppUser(fbUser)
        if (gen !== generation.current) return
        saveKnownUser(appUser)
        setUser(appUser)
        setError(null)
        pending.current?.resolve(appUser)
      } catch (err) {
        if (gen !== generation.current) return
        if (known && !(err instanceof AccountError)) return // server busy: stay signed in
        saveKnownUser(null)
        const message = err instanceof Error ? err.message : "Couldn't load your account."
        setUser(null)
        setError(message)
        pending.current?.reject(new Error(message))
        await signOut(auth).catch(() => undefined)
      } finally {
        if (gen === generation.current) setLoading(false)
        pending.current = null
      }
    })
    return unsub
  }, [])

  const login = useCallback(async (email: string, password: string): Promise<AppUser> => {
    setError(null)
    const profileLoaded = new Promise<AppUser>((resolve, reject) => {
      pending.current = { resolve, reject }
    })
    let fbUser: FirebaseUser
    try {
      fbUser = (await signInWithEmailAndPassword(auth, email.trim(), password)).user
    } catch (err) {
      pending.current = null
      throw new Error(authErrorMessage(err))
    }
    // Normally the auth listener resolves this; the fallback covers re-signing
    // into the same account (where the listener may not fire again).
    const fallback = new Promise<AppUser>((resolve, reject) => {
      setTimeout(() => loadAppUser(fbUser).then(resolve, reject), 6000)
    })
    return Promise.race([profileLoaded, fallback])
  }, [])

  const logout = useCallback(async () => {
    setError(null)
    await signOut(auth)
  }, [])

  const value = useMemo(
    () => ({ user, firebaseUser, loading, error, login, logout }),
    [user, firebaseUser, loading, error, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}

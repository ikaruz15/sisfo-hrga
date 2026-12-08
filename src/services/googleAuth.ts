import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
];

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

let isSigningIn = false;
// Strictly kept in memory — never written to localStorage or sessionStorage
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void,
  onFirebaseUserChange?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    onFirebaseUserChange?.(user);
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) cachedAccessToken = null;
      onAuthFailure?.(user);
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string; idToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan izin akses Google Workspace.');
    }
    const idToken = await result.user.getIdToken();
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken, idToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;
export const getFirebaseCurrentUser = (): User | null => auth.currentUser;
export const getFirebaseIdToken = async (): Promise<string | null> => {
  if (!auth.currentUser) return null;
  return auth.currentUser.getIdToken();
};

export const logoutWorkspace = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};

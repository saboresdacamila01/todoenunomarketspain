'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  getMultiFactorResolver,
  GoogleAuthProvider,
  multiFactor,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  TotpMultiFactorGenerator,
  updatePassword,
  updateProfile,
  type MultiFactorError,
  type MultiFactorResolver,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let persistenceReady: Promise<void> | null = null;
function ensureBrowserPersistence(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (!persistenceReady) {
    persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {});
  }
  return persistenceReady;
}

if (typeof window !== 'undefined') {
  void ensureBrowserPersistence();
}

export async function signInWithGoogle() {
  await ensureBrowserPersistence();
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmail(email: string, password: string) {
  await ensureBrowserPersistence();
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmail(email: string, password: string, displayName: string) {
  await ensureBrowserPersistence();
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  await sendEmailVerification(cred.user).catch(() => {});
  return cred;
}

export async function requestPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User) {
  return sendEmailVerification(user);
}

export async function reloadFirebaseUser(user: User) {
  await reload(user);
  return auth.currentUser;
}

export async function changeCurrentUserPassword(currentPassword: string, newPassword: string) {
  const current = auth.currentUser;
  if (!current || !current.email) {
    throw new Error('No hay una sesión activa con correo y contraseña.');
  }
  const cred = EmailAuthProvider.credential(current.email, currentPassword);
  await reauthenticateWithCredential(current, cred);
  await updatePassword(current, newPassword);
}

export function extractMfaResolver(error: unknown): MultiFactorResolver | null {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: string }).code === 'auth/multi-factor-auth-required'
  ) {
    try {
      return getMultiFactorResolver(auth, error as MultiFactorError);
    } catch {
      return null;
    }
  }
  return null;
}

export async function resolveTotpMfaSignIn(resolver: MultiFactorResolver, verificationCode: string) {
  const totpHint = resolver.hints.find(
    (hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID,
  );
  if (!totpHint) {
    throw new Error(
      'Este usuario utiliza un segundo factor no compatible con código TOTP en navegador (p. ej. SMS).',
    );
  }
  const assertion = TotpMultiFactorGenerator.assertionForSignIn(
    totpHint.uid,
    verificationCode.trim(),
  );
  return resolver.resolveSignIn(assertion);
}

export function getUserEnrolledMfaCount(user: User | null): number {
  if (!user) return 0;
  try {
    return multiFactor(user).enrolledFactors.length;
  } catch {
    return 0;
  }
}

export async function logOut() {
  return signOut(auth);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Error de conexión con Firebase Firestore. Verifica la configuración.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signInAnonymously,
  signOut,
} from 'firebase/auth';
import { getDatabase, ref, set, get } from 'firebase/database';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';

const firebaseConfig = {
  apiKey: "AIzaSyCC24VArE1TRYqvvcr9D-LRPENnqD7j2LY",
  authDomain: "chess-knock.firebaseapp.com",
  databaseURL: "https://chess-knock-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "chess-knock",
  storageBucket: "chess-knock.firebasestorage.app",
  messagingSenderId: "431702421662",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

const googleProvider = new GoogleAuthProvider();

export const signInWithGoogle = async () => {
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error('Google sign-in did not return an ID token.');
    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  }
  return signInWithPopup(auth, googleProvider);
};

export const signInAsGuestFirebase = () => signInAnonymously(auth);

export const saveUserProfileToCloud = async (uid, profileData) => {
  if (!uid || !profileData) return false;
  try {
    await set(ref(db, `users/${uid}/profile`), {
      ...profileData,
      updatedAt: Date.now(),
    });
    return true;
  } catch (err) {
    console.warn('Cloud profile save failed:', err);
    return false;
  }
};

export const loadUserProfileFromCloud = async (uid) => {
  if (!uid) return null;
  try {
    const snap = await get(ref(db, `users/${uid}/profile`));
    return snap.exists() ? snap.val() : null;
  } catch (err) {
    console.warn('Cloud profile load failed:', err);
    return null;
  }
};

// Firebase identity deletion is performed by the authenticated multiplayer
// server after it verifies the Firebase ID token and matching linked UID.
// The client only signs out after the server confirms account deletion.
export const signOutFirebaseUser = async () => {
  if (auth.currentUser) await signOut(auth);
};

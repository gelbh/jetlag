import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => {
  const auth = {
    currentUser: null as { uid: string } | null,
    authStateReady: vi.fn(async () => undefined),
  };
  return {
    auth,
    getAuth: vi.fn(() => auth),
    setPersistence: vi.fn(async () => undefined),
    onAuthStateChanged: vi.fn(
      (_auth: unknown, _callback: (user: { uid: string; isAnonymous: boolean } | null) => void) =>
        () =>
          undefined,
    ),
    signInAnonymously: vi.fn(async () => ({ user: { uid: "anon-1" } })),
  };
});

const completeOAuthRedirectIfPending = vi.hoisted(() => vi.fn(async () => null));

vi.mock("firebase/app", () => ({
  initializeApp: vi.fn(() => ({ name: "[DEFAULT]" })),
  getApps: vi.fn(() => []),
  deleteApp: vi.fn(async () => undefined),
}));

vi.mock("firebase/auth", () => ({
  connectAuthEmulator: vi.fn(),
  getAuth: authMocks.getAuth,
  setPersistence: authMocks.setPersistence,
  browserLocalPersistence: {},
  browserSessionPersistence: {},
  inMemoryPersistence: {},
  signInAnonymously: authMocks.signInAnonymously,
  signOut: vi.fn(),
  onAuthStateChanged: authMocks.onAuthStateChanged,
  GoogleAuthProvider: { PROVIDER_ID: "google.com" },
  EmailAuthProvider: { PROVIDER_ID: "password" },
}));

vi.mock("firebase/app-check", () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: class {},
}));

vi.mock("firebase/firestore", () => ({
  connectFirestoreEmulator: vi.fn(),
  initializeFirestore: vi.fn(),
  memoryLocalCache: vi.fn(),
  persistentLocalCache: vi.fn(),
  persistentMultipleTabManager: vi.fn(),
}));

const lazyTelemetryMocks = vi.hoisted(() => ({
  captureAuthBootstrapFailureLazy: vi.fn(),
  captureAuthPersistenceFallbackLazy: vi.fn(),
  syncAnalyticsIdentityLazy: vi.fn(),
}));

vi.mock("../analytics/lazyTelemetry", () => lazyTelemetryMocks);

vi.mock("../auth/accountAuth", () => ({
  completeOAuthRedirectIfPending,
}));

vi.mock("../../../config/env", () => ({
  clientEnvUsesFirebaseEmulator: vi.fn(() => false),
  getClientEnv: vi.fn(() => ({
    VITE_FIREBASE_APP_CHECK_SITE_KEY: "",
    VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: "",
  })),
  isFirebaseConfiguredFromEnv: vi.fn(() => true),
  readFirebaseConfigFromEnv: vi.fn(() => ({
    apiKey: "demo-api-key",
    authDomain: "demo.firebaseapp.com",
    projectId: "demo",
    storageBucket: "demo.appspot.com",
    messagingSenderId: "123",
    appId: "1:123:web:demo",
  })),
}));

describe("auth bootstrap start", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    authMocks.auth.currentUser = null;
  });

  it("does not start auth until something asks for it", async () => {
    const { isAuthBootstrapReady } = await import("./firebase");

    expect(authMocks.getAuth).not.toHaveBeenCalled();
    expect(isAuthBootstrapReady()).toBe(false);
  });

  it("an early waitForAuthStateReady runs the bootstrap once; idle start is a no-op", async () => {
    const { isAuthBootstrapReady, startAuthBootstrap, waitForAuthStateReady } = await import(
      "./firebase"
    );

    await waitForAuthStateReady();
    expect(isAuthBootstrapReady()).toBe(true);
    expect(authMocks.setPersistence).toHaveBeenCalledTimes(1);
    expect(completeOAuthRedirectIfPending).toHaveBeenCalledTimes(1);

    startAuthBootstrap();
    startAuthBootstrap();
    await waitForAuthStateReady();

    expect(authMocks.setPersistence).toHaveBeenCalledTimes(1);
    expect(completeOAuthRedirectIfPending).toHaveBeenCalledTimes(1);
    expect(authMocks.auth.authStateReady).toHaveBeenCalledTimes(1);
    expect(authMocks.onAuthStateChanged).toHaveBeenCalledTimes(1);
  });

  it("an early ensureAnonymousUser shares the bootstrap with a later start", async () => {
    const { ensureAnonymousUser, startAuthBootstrap } = await import("./firebase");

    const user = await ensureAnonymousUser();
    startAuthBootstrap();

    expect(user).toEqual({ uid: "anon-1" });
    expect(authMocks.setPersistence).toHaveBeenCalledTimes(1);
    expect(authMocks.auth.authStateReady).toHaveBeenCalledTimes(1);
    expect(authMocks.onAuthStateChanged).toHaveBeenCalledTimes(1);
  });

  it("syncs analytics identity on auth state changes", async () => {
    const { startAuthBootstrap } = await import("./firebase");

    startAuthBootstrap();

    const authCallback = authMocks.onAuthStateChanged.mock.calls[0]?.[1] as (
      user: {
        uid: string;
        isAnonymous: boolean;
        email?: string | null;
        displayName?: string | null;
        providerData?: Array<{ providerId: string }>;
        getIdTokenResult?: () => Promise<{ claims: Record<string, unknown> }>;
      } | null,
    ) => void;

    const user1 = {
      uid: "user-1",
      isAnonymous: false,
      email: "user@example.com",
      displayName: "User One",
      providerData: [{ providerId: "google.com" }],
      getIdTokenResult: async () => ({ claims: { email_verified: true } }),
    };
    authMocks.auth.currentUser = user1;
    authCallback(user1);
    await vi.waitFor(() => {
      expect(lazyTelemetryMocks.syncAnalyticsIdentityLazy).toHaveBeenCalledWith({
        uid: "user-1",
        isAnonymous: false,
        isInternal: false,
        email: "user@example.com",
        name: "User One",
        authProvider: "google",
      });
    });

    authMocks.auth.currentUser = null;
    authCallback(null);
    expect(lazyTelemetryMocks.syncAnalyticsIdentityLazy).toHaveBeenCalledWith(null);

    const admin1 = {
      uid: "admin-1",
      isAnonymous: false,
      email: "admin@example.com",
      displayName: "Admin One",
      providerData: [{ providerId: "password" }],
      getIdTokenResult: async () => ({ claims: { admin: true, email_verified: true } }),
    };
    authMocks.auth.currentUser = admin1;
    authCallback(admin1);

    await vi.waitFor(() => {
      expect(lazyTelemetryMocks.syncAnalyticsIdentityLazy).toHaveBeenCalledWith({
        uid: "admin-1",
        isAnonymous: false,
        isInternal: true,
        email: "admin@example.com",
        name: "Admin One",
        authProvider: "email",
      });
    });
  });

  it("discards stale getIdTokenResult after sign-out", async () => {
    const { startAuthBootstrap } = await import("./firebase");

    startAuthBootstrap();

    const authCallback = authMocks.onAuthStateChanged.mock.calls[0]?.[1] as (
      user: {
        uid: string;
        isAnonymous: boolean;
        email?: string | null;
        displayName?: string | null;
        providerData?: Array<{ providerId: string }>;
        getIdTokenResult?: () => Promise<{ claims: Record<string, unknown> }>;
      } | null,
    ) => void;

    let resolveToken!: (value: { claims: Record<string, unknown> }) => void;
    const user = {
      uid: "stale-1",
      isAnonymous: false,
      email: "stale@example.com",
      displayName: "Stale",
      providerData: [{ providerId: "google.com" }],
      getIdTokenResult: () =>
        new Promise<{ claims: Record<string, unknown> }>((resolve) => {
          resolveToken = resolve;
        }),
    };
    authMocks.auth.currentUser = user;
    authCallback(user);
    authMocks.auth.currentUser = null;
    resolveToken({ claims: { email_verified: true } });

    await Promise.resolve();
    await Promise.resolve();

    expect(lazyTelemetryMocks.syncAnalyticsIdentityLazy).not.toHaveBeenCalledWith(
      expect.objectContaining({ uid: "stale-1" }),
    );
  });

  it("exposes the initialized auth uid to live auth readers", async () => {
    const { getFirebaseAuth, resetFirebaseForTests } = await import("./firebase");
    const { readLiveAuthUid } = await import("./liveAuthUid");
    authMocks.auth.currentUser = { uid: "live-uid" };

    getFirebaseAuth();
    expect(readLiveAuthUid()).toBe("live-uid");

    await resetFirebaseForTests();
    expect(readLiveAuthUid()).toBeUndefined();
  });
});

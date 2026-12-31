type LiveAuthUser = { uid: string } | null;
type LiveAuth = { currentUser: LiveAuthUser };
type LiveAuthWatch = (auth: LiveAuth, next: (user: LiveAuthUser) => void) => () => void;

let binding: { auth: LiveAuth; watch: LiveAuthWatch } | null = null;
let stopWatching: (() => void) | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function startWatching(): void {
  if (!binding || stopWatching || listeners.size === 0) {
    return;
  }
  stopWatching = binding.watch(binding.auth, () => {
    notifyListeners();
  });
}

export function bindLiveAuth(auth: LiveAuth, watch: LiveAuthWatch): void {
  stopWatching?.();
  stopWatching = null;
  binding = { auth, watch };
  startWatching();
  notifyListeners();
}

export function readLiveAuthUid(): string | undefined {
  return binding?.auth.currentUser?.uid;
}

export function subscribeLiveAuthUid(listener: () => void): () => void {
  listeners.add(listener);
  startWatching();
  return () => {
    listeners.delete(listener);
  };
}

export function resetLiveAuthUidForTests(): void {
  stopWatching?.();
  stopWatching = null;
  binding = null;
  listeners.clear();
}

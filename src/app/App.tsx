/**
 * The top-level component. For now it is a placeholder that proves the build and
 * hosting work. Milestone 3 replaces it with the menu and the game.
 */
export function App() {
  return (
    <main className="placeholder">
      {/* Decorative, so the empty alt text tells VoiceOver to skip it. */}
      <img src="/icons/icon.svg" alt="" width={96} height={96} />
      <h1>Meridian</h1>
      <p>A strategy game of territory and conquest.</p>
      <p className="status">In development</p>
    </main>
  );
}

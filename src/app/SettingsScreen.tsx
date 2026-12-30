import { Choice, ScreenHeader, Toggle } from './controls';
import { useSettings } from './settings';
import { useGameStore } from './store';

export function SettingsScreen() {
  const show = useGameStore((store) => store.show);
  const { botSpeed, showOdds, undoPlacements, confirmEndPhase, appearance, change } =
    useSettings();
  return (
    <main className="screen">
      <ScreenHeader title="Settings" onBack={() => show('menu')} />
      <Choice
        label="Bot speed"
        options={{ normal: 'Normal', fast: 'Fast', instant: 'Instant' }}
        value={botSpeed}
        // Short for { botSpeed: botSpeed }, the new value under its own name.
        onChange={(botSpeed) => change({ botSpeed })}
      />
      <Choice
        label="Appearance"
        options={{ system: 'System', light: 'Light', dark: 'Dark' }}
        value={appearance}
        onChange={(appearance) => change({ appearance })}
      />
      <Toggle
        label="Battle odds"
        hint="Show your chance of winning before you attack."
        value={showOdds}
        onChange={(showOdds) => change({ showOdds })}
      />
      <Toggle
        label="Undo when placing armies"
        hint="The attack then waits until you tap Attack."
        value={undoPlacements}
        onChange={(undoPlacements) => change({ undoPlacements })}
      />
      <Toggle
        label="Confirm before the next phase"
        hint="Ask first, in case you tap it by accident."
        value={confirmEndPhase}
        onChange={(confirmEndPhase) => change({ confirmEndPhase })}
      />
    </main>
  );
}

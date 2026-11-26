/** Der Teil einer Discord-Interaktion, den die Bestätigung braucht. */
export type FollowUp<M> = { followUp: (message: M) => Promise<unknown> };

/**
 * Die Bestätigung „gekoppelt“ soll sich verwerfen lassen wie die anderen Antworten. Das geht nur als private Folgeantwort auf
 * eine Aktion des Benutzers: wir merken uns die, die den Code erzeugt hat (Discord erlaubt Folgeantworten 15 Minuten lang, der
 * Code gilt nur 5). Es gilt immer nur der neueste Code, also auch nur die neueste Aktion. Klappt die Folgeantwort nicht,
 * kommt die Bestätigung als gewöhnliche Direktnachricht: lieber nicht verwerfbar als gar nicht, denn sie ist auch ein Warnsignal.
 */
export function createPairingNotice<M>(build: () => { followUp: M; direct: () => Promise<unknown> }, onError: (e: Error) => void) {
  let origin: FollowUp<M> | null = null;
  return {
    remember(interaction: FollowUp<M>) { origin = interaction; },
    async send() {
      const from = origin;
      origin = null;
      const message = build();
      try {
        if (from) {
          try { return void (await from.followUp(message.followUp)); }
          catch (e) { onError(e as Error); }
        }
        await message.direct();
      } catch (e) { onError(e as Error); }
    },
  };
}

// Feature flags: things that can be drawn or done in more than one way while we make up our minds.
// Each is one row here, and the first of its options is what everyone gets. The page's address
// chooses another, as ?ships=realistic does. They are kept in the client's state, so whatever
// reads the state reads them there: s.flags.ships. The server knows nothing of them.
//
// When a flag is decided, take out its row, and the compiler names every place that asked.

interface FlagDef {
  /** What it decides. */
  about: string;
  options: readonly [string, ...string[]];
}

export const FLAGS = {
  ships: {
    about: 'How every ship is drawn: flat faces and plain colours, or photographed wood, cloth and metal.',
    options: ['low-poly', 'realistic'],
  },
} as const satisfies Record<string, FlagDef>;

type FlagId = keyof typeof FLAGS;
export type Flags = { readonly [K in FlagId]: (typeof FLAGS)[K]['options'][number] };
export type ShipStyle = Flags['ships'];

/** The flags an address asks for. One it leaves out has its first option, and so has one it gets wrong, which is told of in `wrong`. */
export function readFlags(params: URLSearchParams): { flags: Flags; wrong: string[] } {
  const wrong: string[] = [];
  const chosen = Object.entries(FLAGS).map(([id, { options }]) => {
    const asked = params.get(id);
    const found = options.find((o) => o === asked);
    if (asked !== null && !found) wrong.push(`?${id}=${asked} is not one of: ${options.join(', ')}`);
    return [id, found ?? options[0]];
  });
  return { flags: Object.fromEntries(chosen) as Flags, wrong };
}

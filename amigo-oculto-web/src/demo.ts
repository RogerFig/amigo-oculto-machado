// Fictional, in-memory UX fixtures. Never import production data here.
export type View = 'organizer' | 'participant' | 'platform';
export type Person = {
  id: string;
  name: string;
  kind: 'member' | 'guest' | 'dependent';
  confirmed: boolean;
  guardians: string[];
  receivesOwnResult: boolean;
};

export const initialPeople: Person[] = [
  { id: 'ana', name: 'Ana Oliveira', kind: 'member', confirmed: true, guardians: [], receivesOwnResult: true },
  { id: 'marcos', name: 'Marcos Oliveira', kind: 'member', confirmed: true, guardians: [], receivesOwnResult: true },
  { id: 'bia', name: 'Bia Oliveira', kind: 'dependent', confirmed: true, guardians: ['ana', 'marcos'], receivesOwnResult: false },
  { id: 'helena', name: 'Helena Costa', kind: 'guest', confirmed: false, guardians: [], receivesOwnResult: true },
];

export const kindLabels: Record<Person['kind'], string> = {
  member: 'Lista da família', guest: 'Só neste evento', dependent: 'Dependente',
};

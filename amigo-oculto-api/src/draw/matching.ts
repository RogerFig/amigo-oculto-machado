import { randomInt } from 'node:crypto';

export type Pair = { giverId: string; recipientId: string };
type Pick = (max: number) => number;
const key = (pair: Pair) => `${pair.giverId}:${pair.recipientId}`;
function shuffle<T>(items: T[], pick?: Pick): T[] {
  const result = [...items];
  if (pick) for (let i = result.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new Error('Fonte de aleatoriedade inválida.');
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Internal matching primitive shared by feasibility (deterministic) and draw
// (cryptographically shuffled). Never expose this return value through HTTP.
export function findCompleteMatching(inputIds: string[], restrictions: Pair[], pick?: Pick): Pair[] | null {
  if (new Set(inputIds).size !== inputIds.length || inputIds.length > 500) throw new Error('Inscrições inválidas para o sorteio.');
  const ids = shuffle(inputIds, pick), blocked = new Set(restrictions.map(key));
  const edges = ids.map((giverId, giver) => shuffle(ids.flatMap((recipientId, recipient) => giver !== recipient && !blocked.has(key({ giverId, recipientId })) ? [recipient] : []), pick));
  const left = Array<number>(ids.length).fill(-1), right = Array<number>(ids.length).fill(-1), distance = Array<number>(ids.length).fill(0);
  let shortest = Infinity;
  function layers() {
    const queue: number[] = [];
    for (let u = 0; u < ids.length; u++) { distance[u] = left[u] === -1 ? 0 : Infinity; if (left[u] === -1) queue.push(u); }
    shortest = Infinity;
    for (let i = 0; i < queue.length; i++) if (distance[queue[i]] < shortest) for (const v of edges[queue[i]]) {
      const u = right[v];
      if (u === -1) shortest = distance[queue[i]] + 1;
      else if (distance[u] === Infinity) { distance[u] = distance[queue[i]] + 1; queue.push(u); }
    }
    return shortest !== Infinity;
  }
  function augment(u: number): boolean {
    for (const v of edges[u]) if ((right[v] === -1 && distance[u] + 1 === shortest) || (right[v] !== -1 && distance[right[v]] === distance[u] + 1 && augment(right[v]))) {
      left[u] = v; right[v] = u; return true;
    }
    distance[u] = Infinity; return false;
  }
  let matched = 0;
  while (layers()) for (let u = 0; u < ids.length; u++) if (left[u] === -1 && augment(u)) matched++;
  return matched === ids.length ? ids.map((giverId, index) => ({ giverId, recipientId: ids[left[index]] })) : null;
}

export function assertCompleteMatching(ids: string[], restrictions: Pair[], pairs: Pair[]) {
  const members = new Set(ids), blocked = new Set(restrictions.map(key));
  if (ids.length < 2 || members.size !== ids.length || pairs.length !== ids.length
    || new Set(pairs.map(pair => pair.giverId)).size !== ids.length || new Set(pairs.map(pair => pair.recipientId)).size !== ids.length
    || pairs.some(pair => !members.has(pair.giverId) || !members.has(pair.recipientId) || pair.giverId === pair.recipientId || blocked.has(key(pair)))) {
    throw new Error('Integridade do sorteio inválida. Nenhum resultado pode ser publicado.');
  }
}
export function generateDraw(ids: string[], restrictions: Pair[], pick: Pick = randomInt): Pair[] | null {
  if (ids.length < 2) return null;
  const pairs = findCompleteMatching(ids, restrictions, pick);
  if (pairs) assertCompleteMatching(ids, restrictions, pairs);
  return pairs;
}

import { assetName, type Category, type CategoryId, type SlotId } from "./catalog";

/** Element of a game API, with the address of the picture of each slot. */
export type SourceItem = { name: string; label: string; art: Partial<Record<SlotId, string | null>> };

const VALORANT = "https://valorant-api.com/v1";
const DDRAGON = "https://ddragon.leagueoflegends.com";
const TTL = 5 * 60_000;

export async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} on ${url}`);
  return response;
}

const getJson = async <T>(url: string) => (await (await fetchOk(url)).json()) as T;

type ApiAgent = { displayName: string; displayIcon: string | null; fullPortrait: string | null };
type ApiMap = { displayName: string; splash: string | null; displayIcon: string | null; tacticalDescription: string | null };
type ApiAbility = { displayName: string; displayIcon: string | null };
type ApiAgentAbilities = { displayName: string; abilities: ApiAbility[] };
type ApiWeapon = { displayName: string; displayIcon: string | null };
type ApiChampions = { data: Record<string, { id: string; name: string }> };

const LOADERS: Partial<Record<CategoryId, () => Promise<Omit<SourceItem, "name">[]>>> = {
  agents: async () => {
    const { data } = await getJson<{ data: ApiAgent[] }>(`${VALORANT}/agents?isPlayableCharacter=true`);
    return data.map((agent) => ({ label: agent.displayName, art: { icon: agent.displayIcon, artwork: agent.fullPortrait } }));
  },
  maps: async () => {
    const { data } = await getJson<{ data: ApiMap[] }>(`${VALORANT}/maps`);
    // Only the maps with bomb sites, the other modes are never vetoed.
    return data.filter((map) => map.tacticalDescription).map((map) => ({ label: map.displayName, art: { splash: map.splash, minimap: map.displayIcon } }));
  },
  utilities: async () => {
    const { data } = await getJson<{ data: ApiAgentAbilities[] }>(`${VALORANT}/agents?isPlayableCharacter=true`);
    // Passives and abilities without a picture are skipped.
    return data.flatMap((agent) =>
      agent.abilities
        .filter((ability) => ability.displayIcon)
        .map((ability) => ({ label: `${agent.displayName} ${ability.displayName}`, art: { image: ability.displayIcon } })),
    );
  },
  weapons: async () => {
    const { data } = await getJson<{ data: ApiWeapon[] }>(`${VALORANT}/weapons`);
    return data.map((weapon) => ({ label: weapon.displayName, art: { image: weapon.displayIcon } }));
  },
  champions: async () => {
    const [version] = await getJson<string[]>(`${DDRAGON}/api/versions.json`);
    const { data } = await getJson<ApiChampions>(`${DDRAGON}/cdn/${version}/data/en_US/champion.json`);
    return Object.values(data).map((champion) => ({
      label: champion.name,
      art: { icon: `${DDRAGON}/cdn/${version}/img/champion/${champion.id}.png`, artwork: `${DDRAGON}/cdn/img/champion/splash/${champion.id}_0.jpg` },
    }));
  },
};

// A sync asks for the same list once per element.
const cache = new Map<CategoryId, { at: number; items: SourceItem[] }>();

export async function listSource(category: Category, { fresh = false } = {}): Promise<SourceItem[]> {
  const cached = cache.get(category.id);
  if (!fresh && cached && Date.now() - cached.at < TTL) return cached.items;
  const load = LOADERS[category.id];
  if (!load) return [];
  const items = (await load()).map((item) => ({ ...item, name: assetName(category, item.label) }));
  cache.set(category.id, { at: Date.now(), items });
  return items;
}

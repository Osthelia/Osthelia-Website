import { CARBON_SOURCES, type CarbonSourceValue } from "@osthelia/db/options";

/** A provider keeps its color wherever it appears. Checked for color blindness and contrast on white. */
export const PROVIDER_COLORS: Record<CarbonSourceValue, string> = {
  infomaniak: "#6e35c8",
  exoscale: "#d0479a",
  ovh: "#2a78d6",
  hetzner: "#c2620a",
  bunny: "#0f8a6a",
  anthropic: "#a8323a",
};

export const sortSources = (sources: Iterable<CarbonSourceValue>) => {
  const present = new Set(sources);
  return CARBON_SOURCES.filter((source) => present.has(source));
};

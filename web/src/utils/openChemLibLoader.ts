type OpenChemLibModule = typeof import("openchemlib");

let cachedModule: OpenChemLibModule | null = null;
let inflightPromise: Promise<OpenChemLibModule> | null = null;

export function getCachedOpenChemLib(): OpenChemLibModule | null {
  return cachedModule;
}

export function loadOpenChemLib(): Promise<OpenChemLibModule> {
  if (cachedModule) return Promise.resolve(cachedModule);
  if (!inflightPromise) {
    inflightPromise = import("openchemlib")
      .then((mod) => {
        cachedModule = mod;
        return mod;
      })
      .catch((err) => {
        inflightPromise = null;
        throw err;
      });
  }
  return inflightPromise;
}

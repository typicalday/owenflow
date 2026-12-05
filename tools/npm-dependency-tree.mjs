import { posix } from 'node:path';

const packageName = /^(?:@[a-z0-9_.~-]+\/)?[a-z0-9_.~-]+$/iu;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const unknown = (reason) => ({ status: 'unknown', reason });

function validName(name) {
  return typeof name === 'string' && packageName.test(name) &&
    !name.replace(/^@/u, '').split('/').some((component) => component === '.' || component === '..');
}

function importedName(specifier) {
  if (typeof specifier !== 'string' || /[\\%?#\s\u0000]/u.test(specifier)) return undefined;
  const components = specifier.split('/');
  const name = components.splice(0, specifier.startsWith('@') ? 2 : 1).join('/');
  if (components.some((part) => ['', '.', '..', 'node_modules'].includes(part))) return undefined;
  return validName(name) ? name : undefined;
}

function validSource(from) {
  return typeof from === 'string' && !/[\\\u0000]/u.test(from) &&
    from.split('/').every((component) => component !== '' && component !== '.' && component !== '..');
}

function installCandidates(packages, name, directory) {
  const candidates = [];
  for (let current = directory; ; current = posix.dirname(current)) {
    if (posix.basename(current) !== 'node_modules') {
      const path = posix.join(current, 'node_modules', name);
      if (Object.hasOwn(packages, path)) {
        candidates.push(path);
        const entry = packages[path];
        // An omitted optional install can expose another version farther up the tree.
        if (!entry?.optional && !entry?.devOptional && !entry?.os && !entry?.cpu && !entry?.libc) break;
      }
    }
    if (current === '.') break;
  }
  return candidates;
}

function dependencyMap(entry, field, path) {
  if (!Object.hasOwn(entry, field)) return {};
  const map = entry[field];
  if (!isRecord(map) || Object.entries(map).some(([name, spec]) =>
    !validName(name) || typeof spec !== 'string' || !spec)) {
    throw new Error(`Invalid ${field} at ${path}`);
  }
  return map;
}

function runtimeEdges(entry, path, packages) {
  const dependencies = dependencyMap(entry, 'dependencies', path);
  const optional = dependencyMap(entry, 'optionalDependencies', path);
  const peers = dependencyMap(entry, 'peerDependencies', path);
  const peerMeta = Object.hasOwn(entry, 'peerDependenciesMeta') ? entry.peerDependenciesMeta : {};
  if (!isRecord(peerMeta) || Object.values(peerMeta).some((metadata) =>
    !isRecord(metadata) || (Object.hasOwn(metadata, 'optional') && typeof metadata.optional !== 'boolean'))) {
    throw new Error(`Invalid peerDependenciesMeta at ${path}`);
  }

  const names = [...new Set([...Object.keys(dependencies), ...Object.keys(optional), ...Object.keys(peers)])].sort();
  return names.map((name) => {
    const hasOptional = Object.hasOwn(optional, name);
    const hasDependency = Object.hasOwn(dependencies, name);
    const kind = hasOptional ? 'optional' : hasDependency ? 'dependency' : 'peer';
    const spec = hasOptional ? optional[name] : hasDependency ? dependencies[name] : peers[name];
    const candidates = installCandidates(packages, name, path);
    if (kind === 'peer' && candidates.some((candidate) => candidate.startsWith(`${path}/node_modules/`))) {
      throw new Error(`Peer ${name} is installed inside ${path}`);
    }
    const mayBeAbsent = hasOptional || (kind === 'peer' && peerMeta[name]?.optional === true);
    if (candidates.length === 0 && !mayBeAbsent) throw new Error(`Missing ${kind} ${name} from ${path}`);
    return { name, kind, spec, candidates };
  });
}

function describeInstance(entry, { path, name, chain, chainPaths }, packages) {
  if (!isRecord(entry)) throw new Error(`Invalid lock entry at ${path}`);
  if (entry.link) throw new Error(`Linked install at ${path} has no locked content identity`);
  if (Object.hasOwn(entry, 'name') && !validName(entry.name)) throw new Error(`Invalid package name at ${path}`);
  if (entry.resolved !== undefined &&
      (typeof entry.resolved !== 'string' || !/^https?:\/\//iu.test(entry.resolved))) {
    throw new Error(`Unsupported package source at ${path}`);
  }
  if (typeof entry.version !== 'string' || !entry.version ||
      typeof entry.integrity !== 'string' || !entry.integrity) {
    throw new Error(`Missing version or integrity at ${path}`);
  }

  return {
    path,
    name: entry.name ?? name,
    version: entry.version,
    resolved: entry.resolved,
    integrity: entry.integrity,
    dev: entry.dev === true,
    optional: entry.optional === true,
    devOptional: entry.devOptional === true,
    os: entry.os,
    cpu: entry.cpu,
    libc: entry.libc,
    hasInstallScript: entry.hasInstallScript === true,
    chain,
    chainPaths,
    edges: runtimeEdges(entry, path, packages),
  };
}

export function traceNpmDependency(lockfile, { specifier, from }) {
  if (![2, 3].includes(lockfile?.lockfileVersion) ||
      !isRecord(lockfile.packages) || !isRecord(lockfile.packages[''])) {
    return unknown('Expected an npm package-lock v2 or v3 with a packages table and root entry');
  }
  const name = importedName(specifier);
  if (!name || !validSource(from)) return unknown('Expected a bare package import and a repository-relative source path');

  const { packages } = lockfile;
  const roots = installCandidates(packages, name, posix.dirname(from));
  if (roots.length === 0) return unknown(`No locked install of ${name} resolves from ${from}`);
  const pending = roots.map((path) => ({ path, name, chain: [name], chainPaths: [path] }));
  const instances = new Map();
  for (let index = 0; index < pending.length; index += 1) {
    const location = pending[index];
    const { path, chain, chainPaths } = location;
    if (instances.has(path)) continue;
    try {
      const instance = describeInstance(packages[path], location, packages);
      instances.set(path, instance);
      for (const edge of instance.edges) {
        for (const candidate of edge.candidates) {
          pending.push({
            path: candidate,
            name: edge.name,
            chain: [...chain, edge.name],
            chainPaths: [...chainPaths, candidate],
          });
        }
      }
    } catch (error) {
      return unknown(`${chain.join(' → ')}: ${error.message}`);
    }
  }
  return { status: 'known', instances: [...instances.values()] };
}

export function npmInstanceFingerprint(instance) {
  const { chain, chainPaths, ...identity } = instance;
  return JSON.stringify(identity);
}

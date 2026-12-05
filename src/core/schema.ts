import { Validator, dereference } from "@cfworker/json-schema";
import type { Schema } from "@cfworker/json-schema";
import { snapshotJson } from "./json.ts";

const draft = "2020-12";
const dialect = "https://json-schema.org/draft/2020-12/schema";
const subschema: Schema = { $ref: "#" };
const schemaMap: Schema = { type: "object", additionalProperties: subschema };
const schemaArray: Schema = { type: "array", minItems: 1, items: subschema };
const strings: Schema = { type: "array", items: { type: "string" }, uniqueItems: true };
const nonnegative: Schema = { type: "integer", minimum: 0 };
const typeName: Schema = { enum: ["null", "boolean", "object", "array", "number", "string", "integer"] };

const keywords: Record<string, Schema | boolean> = {
  $id: { type: "string", format: "uri-reference", pattern: "^[^#]*#?$" },
  $schema: { enum: [dialect, dialect + "#"] },
  $ref: { type: "string", minLength: 1, format: "uri-reference" },
  $anchor: { type: "string", pattern: "^[A-Za-z_][-A-Za-z0-9._]*$" },
  $defs: schemaMap,
  $comment: { type: "string" },
  // The underlying validator does not implement dynamic references or custom vocabularies.
  $dynamicRef: false,
  $dynamicAnchor: false,
  $recursiveRef: false,
  $recursiveAnchor: false,
  $vocabulary: false,
  id: false,
  definitions: schemaMap,
  dependencies: false,
  additionalItems: false,
  __absolute_uri__: false,
  __absolute_ref__: false,
  __absolute_recursive_ref__: false,
  type: { anyOf: [typeName, { type: "array", minItems: 1, uniqueItems: true, items: typeName }] },
  enum: { type: "array" },
  allOf: schemaArray,
  anyOf: schemaArray,
  oneOf: schemaArray,
  not: subschema,
  if: subschema,
  then: subschema,
  else: subschema,
  properties: schemaMap,
  patternProperties: schemaMap,
  dependentSchemas: schemaMap,
  dependentRequired: { type: "object", additionalProperties: strings },
  propertyNames: subschema,
  additionalProperties: subschema,
  unevaluatedProperties: false,
  required: strings,
  minProperties: nonnegative,
  maxProperties: nonnegative,
  prefixItems: schemaArray,
  items: subschema,
  contains: subschema,
  unevaluatedItems: false,
  minContains: nonnegative,
  maxContains: nonnegative,
  minItems: nonnegative,
  maxItems: nonnegative,
  uniqueItems: { type: "boolean" },
  minLength: nonnegative,
  maxLength: nonnegative,
  pattern: { type: "string" },
  format: { type: "string" },
  minimum: { type: "number" },
  maximum: { type: "number" },
  exclusiveMinimum: { type: "number" },
  exclusiveMaximum: { type: "number" },
  multipleOf: { type: "number", exclusiveMinimum: 0 },
  title: { type: "string" },
  description: { type: "string" },
  deprecated: { type: "boolean" },
  readOnly: { type: "boolean" },
  writeOnly: { type: "boolean" },
  examples: { type: "array" },
  contentEncoding: { type: "string" },
  contentMediaType: { type: "string" },
  contentSchema: subschema,
};

const meta = new Validator({ type: ["object", "boolean"], properties: keywords }, draft, false);

function discardUnknownAnnotations(schema: Schema | boolean): void {
  if (typeof schema === "boolean") return;
  if (schema.$ref !== undefined) {
    const separator = schema.$ref.indexOf("#");
    if (separator !== -1) {
      // Match the validator's JSON Pointer keys after decoding the URI fragment.
      const fragment = decodeURIComponent(schema.$ref.slice(separator + 1));
      schema.$ref = schema.$ref.slice(0, separator + 1) + encodeURI(fragment).replace(/#/g, "%23");
    }
  }
  for (const [key, value] of Object.entries(schema)) {
    if (!Object.hasOwn(keywords, key) && key !== "default" && key !== "const") {
      // Unknown keywords are annotations. Prevent cfworker from indexing annotation data as schemas.
      delete schema[key];
      continue;
    }
    const definition = keywords[key];
    if (definition === subschema) discardUnknownAnnotations(value);
    if (definition === schemaMap) Object.values(value as Record<string, Schema | boolean>).forEach(discardUnknownAnnotations);
    if (definition === schemaArray) (value as (Schema | boolean)[]).forEach(discardUnknownAnnotations);
  }
}

function describeFailure(result: ReturnType<Validator["validate"]>): string {
  const issue = result.errors[0];
  return issue ? `${issue.instanceLocation || "#"}: ${issue.error}` : "schema validation failed";
}

export function compileSchema(value: unknown, context: string): Validator {
  try {
    // cfworker annotates the private copy with resolved schema URIs.
    const schema = snapshotJson(value, context, false) as Schema | boolean;
    const result = meta.validate(schema);
    if (!result.valid) {
      throw new Error(describeFailure(result));
    }
    discardUnknownAnnotations(schema);
    const lookup = dereference(schema);
    const visited = new Set<Schema>();
    const active = new Set<Schema>();
    const anchorLocations = new Set<string>();
    const nodes = new Set(Object.values(lookup));
    for (const node of nodes) {
      if (typeof node === "boolean") continue;
      if (node.format !== undefined && Object.hasOwn(Object.prototype, node.format)) {
        throw new Error(`invalid format name ${node.format}`);
      }
      if (node.pattern !== undefined) new RegExp(node.pattern, "u");
      for (const pattern of Object.keys(node.patternProperties ?? {})) new RegExp(pattern, "u");
      if (node.__absolute_ref__ && lookup[node.__absolute_ref__.replace(/#$/, "")] === undefined) {
        throw new Error(`unresolved reference ${node.$ref}`);
      }
      if (node.$anchor && node.__absolute_uri__) {
        const location = new URL(`#${node.$anchor}`, node.__absolute_uri__).href;
        if (anchorLocations.has(location)) throw new Error(`duplicate schema anchor ${location}`);
        anchorLocations.add(location);
      }
    }

    function visit(node: Schema | boolean): void {
      if (typeof node === "boolean" || visited.has(node)) return;
      if (active.has(node)) throw new Error("schema reference recurses without consuming input");
      active.add(node);
      if (node.__absolute_ref__) visit(lookup[node.__absolute_ref__.replace(/#$/, "")]!);
      for (const child of [
        ...node.allOf ?? [], ...node.anyOf ?? [], ...node.oneOf ?? [],
        node.not, node.if, node.then, node.else, ...Object.values(node.dependentSchemas ?? {}),
      ]) {
        if (child !== undefined) visit(child);
      }
      active.delete(node);
      visited.add(node);
    }
    for (const node of nodes) visit(node);
    return new Validator(schema, draft, false);
  } catch (error) {
    throw new TypeError(`${context} has an invalid schema: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function validateArtifact(validator: Validator, value: unknown, context: string): unknown {
  const snapshot = snapshotJson(value, context);
  const result = validator.validate(snapshot);
  if (!result.valid) throw new TypeError(`${context} ${describeFailure(result)}`);
  return snapshot;
}

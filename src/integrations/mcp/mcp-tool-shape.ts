// A server handed an unrecognised parameter typically returns an empty, successful
// result, indistinguishable from "no matches" — so arguments are resolved and checked.

/** Order is preference. */
const QUERY_CANDIDATES = ['query', 'q', 'search', 'searchQuery', 'search_query', 'text'];

const TOP_K_CANDIDATES = ['topK', 'top_k', 'limit', 'maxResults', 'max_results', 'count', 'n'];

interface JsonSchemaProperty {
  type?: unknown;
  [key: string]: unknown;
}

export interface ToolSchemaShape {
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
  additionalProperties: boolean;
}

/** Only the JSON Schema subset tool input schemas use; no `$ref` or `oneOf`. */
export function readToolSchema(inputSchema: unknown): ToolSchemaShape | null {
  if (!isRecord(inputSchema)) return null;
  if (inputSchema.type !== undefined && inputSchema.type !== 'object') return null;

  const properties = isRecord(inputSchema.properties) ? inputSchema.properties : {};
  const required = Array.isArray(inputSchema.required)
    ? inputSchema.required.filter((name): name is string => typeof name === 'string')
    : [];

  const parsed: Record<string, JsonSchemaProperty> = {};
  for (const [name, value] of Object.entries(properties)) {
    parsed[name] = isRecord(value) ? value : {};
  }

  return {
    properties: parsed,
    required,
    // Absent means "allowed" in JSON Schema.
    additionalProperties: inputSchema.additionalProperties !== false,
  };
}

/**
 * A configured `queryArg` is checked, not trusted: a typo would search for nothing
 * forever. Null means the caller skips the tool rather than register a dud.
 */
export function resolveQueryArg(schema: ToolSchemaShape, configured?: string): string | null {
  if (configured) {
    return schema.properties[configured] ? configured : null;
  }

  for (const candidate of QUERY_CANDIDATES) {
    if (isStringProperty(schema.properties[candidate])) return candidate;
  }

  // One required string parameter is unambiguous; two are not.
  const requiredStrings = schema.required.filter((name) =>
    isStringProperty(schema.properties[name]),
  );
  return requiredStrings.length === 1 ? requiredStrings[0] : null;
}

export function resolveTopKArg(schema: ToolSchemaShape): string | null {
  for (const candidate of TOP_K_CANDIDATES) {
    if (isNumberProperty(schema.properties[candidate])) return candidate;
  }
  return null;
}

/**
 * Fails closed. `AgentTool` only carries `{query, topK}`, so no document text can
 * reach an arbitrary parameter; this proves the two we send are declared. Kept
 * small rather than a JSON Schema library so a security gate is auditable at a glance.
 */
export function validateToolArguments(
  args: Record<string, unknown>,
  schema: ToolSchemaShape,
): void {
  for (const [name, value] of Object.entries(args)) {
    const property = schema.properties[name];
    if (!property) {
      throw new Error(`Argument "${name}" is not declared by the tool's input schema`);
    }
    if (!matchesType(value, property.type)) {
      throw new Error(`Argument "${name}" must be ${String(property.type)}, got ${typeof value}`);
    }
  }

  const missing = schema.required.filter((name) => args[name] === undefined);
  if (missing.length > 0) {
    throw new Error(`Missing required argument(s): ${missing.join(', ')}`);
  }
}

function matchesType(value: unknown, type: unknown): boolean {
  if (typeof type !== 'string') return true;

  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isRecord(value);
    default:
      return true;
  }
}

function isStringProperty(property: JsonSchemaProperty | undefined): boolean {
  return property !== undefined && (property.type === 'string' || property.type === undefined);
}

function isNumberProperty(property: JsonSchemaProperty | undefined): boolean {
  return property !== undefined && (property.type === 'number' || property.type === 'integer');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

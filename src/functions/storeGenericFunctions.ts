import xxhash from 'xxhashjs';
import { sendData } from '../core/engine.js';
import { Timestamp, Pointer } from '../core/schema.js';

export type ResultOrder = "ascending" | "descending";

/**
 * Utility functions for handling custom keys and values in a generic store.
 * These functions include converting custom keys, processing bulk keys and values,
 * and converting values to a binary query format.
 */
function convertCustomKey(key: string): string {
    return xxhash.h32().update(key.toString()).digest().toNumber().toString();
}

/** * Converts an array of custom keys to their hashed string representations.
 * @param keys - An array of keys, which can be strings or numbers.
 * @returns An array of hashed string representations of the keys.
 * */
function convertCustomKeys(keys: string[]): string[] {
    return keys.map(convertCustomKey);
}

/**
 * Converts an object of custom keys and values to their hashed string representations.
 * @param keysValues - An object where keys can be strings or numbers, and values can be any type.
 * @returns An object with hashed string keys and original values.
 */
function convertCustomKeysValues(keysValues: { [key: string]: any }): { [key: string]: any } {
    return Object.fromEntries(
        Object.entries(keysValues).map(([key, value]) => [convertCustomKey(key), value])
    );
}

const BLANK_FIELD_NAME_ERROR = "Field names must not be empty or whitespace-only";

/**
 * Returns true when `value` contains an object field name that is empty or
 * made only of spaces, tabs, `\n` or `\r`, at any depth (objects nested in
 * objects or arrays). Empty-string *values* are fine; only names are checked.
 * Used on write paths only, so existing data stays readable and searchable.
 */
function hasBlankFieldName(value: unknown): boolean {
    return value !== null && typeof value === 'object' && blankFieldNameIn(value, new WeakSet());
}

// Kept cheap because it runs on every write: no regex, no per-key
// allocation, and only objects and arrays are recursed into.
function blankFieldNameIn(value: object, seen: WeakSet<object>): boolean {
    if (Array.isArray(value)) {
        for (const item of value) {
            if (item !== null && typeof item === 'object' && blankFieldNameIn(item, seen)) return true;
        }
        return false;
    }
    if (seen.has(value)) return false;
    seen.add(value);
    for (const name in value) {
        if (!Object.prototype.hasOwnProperty.call(value, name)) continue;
        if (isBlankName(name)) return true;
        const inner = (value as Record<string, unknown>)[name];
        if (inner !== null && typeof inner === 'object' && blankFieldNameIn(inner, seen)) return true;
    }
    return false;
}

function isBlankName(name: string): boolean {
    for (let i = 0; i < name.length; i++) {
        const c = name.charCodeAt(i);
        if (c !== 32 && c !== 9 && c !== 10 && c !== 13) return false;
    }
    return true;
}

/**
 * Throws when any of the given values has an empty or whitespace-only field name.
 */
function assertNoBlankFieldNames(...values: unknown[]): void {
    if (values.some((v) => hasBlankFieldName(v))) {
        throw new Error(BLANK_FIELD_NAME_ERROR);
    }
}

/**
 * Processes bulk keys and values, converting any Timestamp or Pointer instances
 * to their appropriate string representations and hashing the keys.
 * @param bulkKeysValues - An object containing bulk keys and values.
 * @returns An object with processed keys and values.
 */
function processBulkKeysValues(bulkKeysValues: { [key: string]: any }): { [key: string]: any } {
    const bulkKeysValuesProcessed: { [key: string]: any } = {};

    Object.keys(bulkKeysValues).forEach((key) => {
        const originalEntry = bulkKeysValues[key];
        const entry = originalEntry instanceof Pointer
            ? originalEntry
            : { ...originalEntry };

        if (entry instanceof Object) {
            const inner = entry as { [key: string]: any };
            const processedKey = !isNaN(Number(key)) ? key : convertCustomKey(key);

            Object.keys(inner).forEach((prop) => {
                const value = inner[prop];
                if (value instanceof Timestamp) {
                    inner[prop] = value.timestamp;
                }
            });

            if (entry instanceof Pointer) {
                bulkKeysValuesProcessed[processedKey] = JSON.stringify(entry.setupPointer());
                return;
            }

            delete inner.schema;
            bulkKeysValuesProcessed[processedKey] = JSON.stringify(inner);
        }
    });

    return bulkKeysValuesProcessed;
}

/**
 * Converts a class instance to a binary query string.
 * @param cls - The class instance containing store properties.
 * @param options - An object containing various options for the query.
 * @returns A JSON string representing the binary query.
 * */
function convertToBinaryQuery(cls: any, options: { [key: string]: any } = {}): string {
    const {
        key = null,
        value = {},
        expireSec = 0,
        bulkValues = [],
        bulkKeys = [],
        bulkKeysValues = {},
        searchCriteria = {},
        limitOutput = { start: 0, stop: 0 },
        order = null,
        withPointers = false,
        schema = null,
        keyIncluded = false,
        pointersMetadata = false,
        volumes = [],
        latestVolume = false,
        semanticQuery = null,
        minScore = null,
        semanticFilter = null,
        semanticVector = null,
        semanticVectors = {},
        semanticVectorList = [],
        waitForIndex = null,
    } = options;

    const { processedValue, foundSchema } = processValue(value);
    const { processedBulkValues, uniqueSchema } = processBulkValues(bulkValues);

    const updateSchemas = new Set<string>();
    for (const entry of Object.values(bulkKeysValues)) {
        const record = entry as Record<string, unknown> | null;
        if (record && typeof record === 'object' && typeof record.schema === 'string') {
            updateSchemas.add(record.schema);
        }
    }
    if (updateSchemas.size > 1) {
        throw new Error("Bulk values must have the same schema");
    }
    const updateSchema = updateSchemas.size === 1
        ? updateSchemas.values().next().value
        : null;
    const bulkKeysValuesProcessed = processBulkKeysValues(bulkKeysValues);
    const processedSearchCriteria = processSearchCriteria(searchCriteria);

    const queryDict: { [key: string]: any } = {
        username: cls.username,
        password: cls.password,
        namespace: cls.namespace,
        store: cls.store,
        keyspace: cls.keyspace,
        persistent: cls.persistent,
        distributed: cls.distributed,
        limit_output: limitOutput,
        order,
        key,
        value: JSON.stringify(processedValue),
        command: cls.command,
        expire: expireSec,
        bulk_values: processedBulkValues.map(v => JSON.stringify(v)),
        bulk_keys: bulkKeys,
        bulk_keys_values: bulkKeysValuesProcessed,
        // `semantic_search` sends the raw query text (the engine trims it as a
        // plain string); every other command sends a JSON-encoded filter map.
        search_criteria: semanticQuery !== null ? semanticQuery : JSON.stringify(processedSearchCriteria),
        with_pointers: withPointers,
        schema: foundSchema ? foundSchema : uniqueSchema ? uniqueSchema : updateSchema ? updateSchema : schema,
        key_included: keyIncluded,
        pointers_metadata: pointersMetadata,
        volumes,
        latest_volume: latestVolume,
    };

    // Search commands apply min_score to their final mode score before
    // pagination; omit it when unset so existing wire payloads stay unchanged.
    if (minScore !== null) {
        queryDict.min_score = minScore;
    }

    // Hybrid metadata pre-filter for `semantic_search` (hard AND constraint,
    // same criteria shape as lookupKeysWhere — Timestamp/Pointer supported).
    // Omit when null so the wire is unchanged for existing commands.
    if (semanticFilter !== null) {
        queryDict.semantic_filter = JSON.stringify(processSearchCriteria(semanticFilter));
    }
    if (semanticVector !== null) queryDict.semantic_vector = semanticVector;
    if (Object.keys(semanticVectors).length > 0) queryDict.semantic_vectors = semanticVectors;
    if (semanticVectorList.length > 0) queryDict.semantic_vector_list = semanticVectorList;

    // Per-request wait_for_index override for persistent writes; omit when null
    // so the server falls back to its DB-wide default (existing wire unchanged).
    if (waitForIndex !== null) {
        queryDict.wait_for_index = waitForIndex;
    }

    return JSON.stringify(queryDict);
}

function processSearchCriteria(searchCriteria: object[]): object {
    const processedCriteria: { [key: string]: any } = {};
    for (const key in searchCriteria) {
        if (searchCriteria[key] instanceof Pointer) {

            if (processedCriteria['pointers'] === undefined) {
                processedCriteria['pointers'] = { [key]: searchCriteria[key].setupPointer() };
            } else {
                processedCriteria['pointers'][key] = searchCriteria[key].setupPointer();
            }

        } else {
            processedCriteria[key] = searchCriteria[key];
        }
    }
    return processedCriteria;
}

/**
 * Processes a single value, converting any Timestamp or Pointer instances
 * to their appropriate string representations.
 * @param value - The value to process, which can be any type.
 * @returns An object containing the processed value and the found schema, if any.
 */
function processValue(value: any): { processedValue: any, foundSchema: string | null } {

    let foundSchema = null;

    if (value) {
        if (value instanceof Object) {
            if (value.hasOwnProperty('schema')) {
                foundSchema = value['schema'];
                delete value['schema'];
            }

            for (const prop in value) {
                if (value[prop] instanceof Timestamp) {
                    value[prop] = value[prop].timestamp; // Convert Timestamp to ISO string
                }
                if (value[prop] instanceof Pointer) {
                    value[prop] = value[prop].setupPointer(); // Serialize Pointer
                }
            }

        }
        return { processedValue: value, foundSchema };
    }
    return { processedValue: value, foundSchema };
}

/** * Processes an array of bulk values, converting any Timestamp or Pointer instances
 * to their appropriate string representations and ensuring all values have the same schema.
 * @param bulkValues - An array of values to process.
 * @returns An object containing the processed bulk values and the unique schema, if any.
 */
function processBulkValues(bulkValues: any[]) {
    let arrayWithValues: any[] = [];
    let uniqueSchemas: Set<string> = new Set();

    if (bulkValues.length > 0) {
        bulkValues.forEach((val, i) => {
            const { processedValue, foundSchema } = processValue(val);
            if (foundSchema) {
                if (uniqueSchemas.size > 1) {
                    throw new Error("Bulk values must have the same schema");
                } else {

                    uniqueSchemas.add(foundSchema);
                }
            }
            arrayWithValues.push(processedValue);
        });
    }

    return { processedBulkValues: arrayWithValues, uniqueSchema: uniqueSchemas.size > 0 ? uniqueSchemas.values().next().value : null };
}

/**
 * Runs a query against the store using the provided class instance.
 * @param cls - The class instance containing store properties.
 * @param query - The query string to execute.
 * @returns A promise that resolves with the result of the query.
 */
async function runQuery(cls: any, query: string, callback?: (data: any) => void, subscribe = false, onClose?: (reason: string) => void): Promise<unknown> {
    const port = subscribe ? cls.port + 1 : cls.port;
    // Subscriptions are never pooled; sendData routes on that internally.
    return sendData(cls.host, port, query, callback, cls.useTls, cls.pool, cls.tls ?? null, onClose);
}

/**
 * Displays the properties of a store class instance.
 * @param cls - The class instance containing store properties.
 */
function showStoreProperties(cls: any): void {
    console.log(
        `Store Name: ${cls.store}\n` +
        `Store Namespace: ${cls.namespace}\n` +
        `Persistent: ${cls.persistent}\n` +
        `Distributed: ${cls.distributed}\n` +
        `Host: ${cls.host}\n` +
        `Port: ${cls.port}\n` +
        `Username: ${cls.username}\n` +
        `Password: ${cls.password}\n`
    );
}

export { convertCustomKey, convertCustomKeys, convertCustomKeysValues, convertToBinaryQuery, runQuery, showStoreProperties, processBulkKeysValues, hasBlankFieldName, assertNoBlankFieldNames };

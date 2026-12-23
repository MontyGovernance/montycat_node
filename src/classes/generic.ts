import { Field } from '../core/schema.js';
import {
    convertCustomKey,
    convertCustomKeys,
    convertCustomKeysValues,
    convertToBinaryQuery,
    runQuery,
    assertNoBlankFieldNames,
} from '../functions/storeGenericFunctions.js'
import type { ResultOrder } from '../functions/storeGenericFunctions.js';
import { inspect } from 'util';

export enum SearchMode {
    Semantic = 'semantic',
    Keyword = 'keyword',
    Hybrid = 'hybrid',
}

/**
 * GenericKV class that provides a base for key-value store operations.
 * It includes methods for inserting, updating, retrieving, and deleting keys and values.
 */
class GenericKV {
    static store: string = "";
    static command: string = "";
    static persistent: boolean = false;
    static distributed: boolean = false;
    static keyspace: string;
    static username: string;
    static password: string;

    keyspace: string;
    username: string;
    password: string;

    constructor(options: { keyspace: string; username: string; password: string }) {
        this.keyspace = options.keyspace;
        this.username = options.username;
        this.password = options.password;
    }

    static [inspect.custom]() {
        return this.name;
    }

    static connectEngine(engine: { pool?: unknown }) {
        Object.assign(this, engine);
        // Copied explicitly rather than left to Object.assign. Only the *config*
        // travels here; the pool itself lives in a module-level registry keyed
        // by endpoint and TLS trust configuration, so keyspaces using the same
        // settings share a single pool instead of each getting its own.
        (this as any).pool = (engine as any).pool ?? null;
        // Likewise for trust: a keyspace must require exactly what its engine
        // was told to require, not merely whether TLS is on.
        (this as any).tls = (engine as any).tls ?? null;
    }

    /**
     * Get value from a store
     * @param key - The key for the value to retrieve.
     * @param customKey - The custom key for the value to retrieve.
     * @param withPointers - Whether to include pointers in the retrieved value.
     * @return A promise that resolves with the retrieved value.
     */
    static async getValue({ key = "", customKey = null, withPointers = false, keyIncluded = false, pointersMetadata = false }: { key?: string; customKey?: string | null; withPointers?: boolean; keyIncluded?: boolean; pointersMetadata?: boolean } = {}): Promise<any> {

        try {
            if (key && customKey) {
                throw new Error("Provide either 'key' or 'customKey', not both.");
            }

            if (!key && !customKey) {
                throw new Error("Provide either 'key' or 'customKey'.");
            }

            if (customKey) key = convertCustomKey(customKey);

            this.command = "get_value";
            const query = convertToBinaryQuery(this, { key, withPointers, keyIncluded, pointersMetadata });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * List all depending keys for a given key or custom key.
     * @param key - The key for which to list depending keys.
     * @param customKey - The custom key for which to list depending keys.
     * @returns A promise that resolves with the list of depending keys.
     * */
    static async listAllDependingKeys({ key = "", customKey = null }: { key?: string; customKey?: string | null } = {}): Promise<any> {
        try {
            if (key && customKey) {
                throw new Error("Provide either 'key' or 'customKey', not both.");
            }

            if (!key && !customKey) {
                throw new Error("Provide either 'key' or 'customKey'.");
            }

            if (customKey) key = convertCustomKey(customKey);

            this.command = "list_all_depending_keys";
            const query = convertToBinaryQuery(this, { key });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    static async listAllSchemasInKeyspace(): Promise<any> {
        this.command = "list_all_schemas_in_keyspace";
        const query = convertToBinaryQuery(this, {});
        return runQuery(this, query);
    }

    /**
     * Deletes a key from the keyspace.
     * @param key - The key to delete.
     * @param customKey - The custom key to delete.
     * @return A promise that resolves with the result of the deletion.
     * */
    static async deleteKey({ key = "", customKey = null, waitForIndex = null }: { key?: string; customKey?: string | null; waitForIndex?: boolean | null } = {}): Promise<any> {
        try {
            if (key && customKey) {
                throw new Error("Provide either 'key' or 'customKey', not both.");
            }

            if (customKey) key = convertCustomKey(customKey);

            if (!key) {
                throw new Error("No key provided");
            }

            this.command = "delete_key";
            const query = convertToBinaryQuery(this, { key, waitForIndex });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Deletes a bulk of keys from the keyspace.
     * @param bulkKeys - An array of keys to delete.
     * @param bulkCustomKeys - An array of custom keys to delete.
     * @return A promise that resolves with the result of the deletion.
     * */
    static async deleteBulk({ bulkKeys = [], bulkCustomKeys = [], waitForIndex = null }: { bulkKeys?: string[]; bulkCustomKeys?: string[]; waitForIndex?: boolean | null } = {}): Promise<any> {
        try {
            if (bulkCustomKeys.length) bulkKeys = bulkKeys.concat(convertCustomKeys(bulkCustomKeys));

            if (!bulkKeys || bulkKeys.length === 0) {
                throw new Error("No keys provided");
            }

            this.command = "delete_bulk";
            const query = convertToBinaryQuery(this, { bulkKeys, waitForIndex });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Gets bulk values from the keyspace.
     * @param bulkKeys - An array of keys to retrieve.
     * @param bulkCustomKeys - An array of custom keys to retrieve.
     * @param limitOutput - An object specifying the start and stop indices for limiting output.
     * @param withPointers - Whether to include pointers in the retrieved values.
     * @param keyIncluded - Whether to include the keys in the retrieved values.
     * @param pointersMetadata - Whether to include metadata for the pointers in the retrieved values.
     * @param volumes - An array of volumes to retrieve values from.
     * @param latestVolume - Whether to retrieve values from the latest volume only.
     * @returns A promise that resolves with the retrieved keys.
     */
    static async getBulk({ bulkKeys = [], bulkCustomKeys = [], limitOutput = { start: 0, stop: 0 }, order = null, withPointers = false, keyIncluded = false, pointersMetadata = false, volumes = [], latestVolume = false }: { bulkKeys?: string[]; bulkCustomKeys?: string[]; limitOutput?: { start: number; stop: number }; order?: ResultOrder | null; withPointers?: boolean; keyIncluded?: boolean; pointersMetadata?: boolean; volumes?: string[]; latestVolume?: boolean } = {}): Promise<any> {

        try {
            if (bulkCustomKeys.length) bulkKeys = bulkKeys.concat(convertCustomKeys(bulkCustomKeys));

            const selectedOptions = [
                bulkKeys.length > 0,
                volumes.length > 0 || latestVolume || (limitOutput.start !== 0 || limitOutput.stop !== 0),
            ].filter(Boolean).length;

            if (selectedOptions !== 1) {
                throw new Error("Please provide keys or volumes/latest volume or limit.");
            }

            this.command = "get_bulk";
            const query = convertToBinaryQuery(this, { bulkKeys, limitOutput, order, withPointers, keyIncluded, pointersMetadata, volumes, latestVolume });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Updates a bulk of keys and values in the keyspace.
     * @param bulkKeysValues - An object where keys are the keys to update and values are the new values.
     * @param bulkCustomKeysValues - An object where custom keys are the keys to update and values are the new values.
     * @param vectors - Numeric keys mapped to precomputed vectors.
     * @param customVectors - Custom keys mapped to precomputed vectors; keys are converted before sending.
     * @param waitForIndex - Optional override for waiting until indexes are updated.
     * @return A promise that resolves with the result of the update.
     */
    static async updateBulk({ bulkKeysValues = {}, bulkCustomKeysValues = {}, vectors = {}, customVectors = {}, waitForIndex = null }: { bulkKeysValues?: { [key: string]: any }; bulkCustomKeysValues?: { [key: string]: any }; vectors?: Record<string, number[]>; customVectors?: Record<string, number[]>; waitForIndex?: boolean | null } = {}): Promise<any> {
        try {
            if (Object.keys(bulkCustomKeysValues).length) {
                bulkKeysValues = { ...bulkKeysValues, ...convertCustomKeysValues(bulkCustomKeysValues) };
            }

            if (Object.keys(bulkKeysValues).length === 0) {
                throw new Error("No keys provided");
            }

            // Only the values are checked: the outer keys are record keys, not field names.
            assertNoBlankFieldNames(...Object.values(bulkKeysValues));

            this.command = "update_bulk";
            const semanticVectors = { ...vectors, ...convertCustomKeysValues(customVectors) };
            const query = convertToBinaryQuery(this, { bulkKeysValues, semanticVectors, waitForIndex });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Looks up keys based on search criteria.
     * @param searchCriteria - An object containing the search criteria.
     * @param limitOutput - An object specifying the start and stop indices for limiting output.
     * @param schema - The schema to use for the lookup.
     * @returns A promise that resolves with the result of the lookup.
     */
    static async lookupKeysWhere({ searchCriteria = {}, limitOutput = { start: 0, stop: 0 }, order = null, schema = null }: { searchCriteria?: { [key: string]: any }; limitOutput?: { start: number; stop: number }; order?: ResultOrder | null; schema?: any } = {}): Promise<any> {
        try {
            this.command = "lookup_keys";
            const query = convertToBinaryQuery(this, { searchCriteria, limitOutput, order, schema });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Looks up values based on search criteria.
     * @param searchCriteria - An object containing the search criteria.
     * @param limitOutput - An object specifying the start and stop indices for limiting output.
     * @param withPointers - Whether to include pointers in the retrieved values.
     * @param schema - The schema to use for the lookup.
     * @param keyIncluded - Whether to include the keys in the retrieved values.
     * @param pointersMetadata - Whether to include metadata for the pointers in the retrieved values.
     * @return A promise that resolves with the result of the lookup.
     */
    static async lookupValuesWhere({ searchCriteria = {}, limitOutput = { start: 0, stop: 0 }, order = null, withPointers = false, schema = null, keyIncluded = false, pointersMetadata = false }: { searchCriteria?: { [key: string]: any }; limitOutput?: { start: number; stop: number }; order?: ResultOrder | null; withPointers?: boolean; schema?: any; keyIncluded?: boolean; pointersMetadata?: boolean } = {}): Promise<any> {

        try {
            this.command = "lookup_values";
            const query = convertToBinaryQuery(this, { searchCriteria, limitOutput, order, withPointers, schema, keyIncluded, pointersMetadata });
            return runQuery(this, query);
        } catch (err) {
            throw err;
        }
    }

    /**
     * Shared core for `semanticSearchGetKeys` / `semanticSearchGetValues`.
     * The server command is the same either way (`semantic_search`); the two
     * public methods differ only in which value-inclusion flags they pass,
     * so the wire call lives here once.
     */
    private static async semanticSearchCore(query: string, vector: number[] | null, limitOutput: { start: number; stop: number }, minScore: number | null, filters: object | null, withPointers: boolean, keyIncluded: boolean, pointersMetadata: boolean, mode: SearchMode): Promise<any> {
        if (filters !== null && Object.keys(filters).length === 0) {
            throw new Error("Search filters cannot be empty.");
        }
        if ((mode !== SearchMode.Semantic || vector === null) && (!query || !query.trim())) {
            throw new Error("No query text provided for semantic search.");
        }
        if (vector !== null && (vector.length === 0 || vector.some(value => !Number.isFinite(value)))) {
            throw new Error("Semantic vector must contain only finite numbers.");
        }

        this.command = `${mode}_search`;
        const binaryQuery = convertToBinaryQuery(this, {
            semanticQuery: query,
            semanticVector: vector,
            limitOutput,
            minScore,
            semanticFilter: filters,
            withPointers,
            keyIncluded,
            pointersMetadata,
        });
        return runQuery(this, binaryQuery);
    }

    /**
     * Semantic (vector similarity) search returning ranked keys only.
     *
     * Ranks stored items by how close their embeddings are to the embedding of
     * `query` and returns just the matched key and score for each hit — the
     * lightweight variant when you only need identity + ranking (e.g. to then
     * `getBulk` a page, or to test membership). Use `semanticSearchGetValues`
     * when you want the values inline.
     *
     * Semantic search must be enabled first (see `Engine.enableSemanticSearch`).
     * The keyspace is embedded in the background as items are written, so
     * results reflect whatever has been embedded so far.
     *
     * @param query - Query text; it may be empty when `vector` is supplied.
     * @param vector - Optional precomputed query vector that bypasses text embedding.
     * @param limitOutput - Start/stop over the ranked hits; `{start: 0, stop: 0}`
     *                      (the default) lets the server apply its default top-k (10).
     * @param minScore - Drop hits whose cosine similarity (in [-1, 1]) is below
     *                   this value. Default null (no score filter).
     * @return A promise resolving with ranked hits, each `{__key__, __score__}`.
     */
    static async searchKeys({ query, mode = SearchMode.Semantic, filters = null, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null }: { query: string; mode?: SearchMode; filters?: object | null; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null }): Promise<any> {
        return this.semanticSearchCore(query, vector, limitOutput, minScore, filters, false, false, false, mode);
    }

    static async searchValues({ query, mode = SearchMode.Semantic, filters = null, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null, withPointers = false, pointersMetadata = false }: { query: string; mode?: SearchMode; filters?: object | null; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null; withPointers?: boolean; pointersMetadata?: boolean }): Promise<any> {
        return this.semanticSearchCore(query, vector, limitOutput, minScore, filters, withPointers, true, pointersMetadata, mode);
    }

    /** @deprecated Use `searchKeys`; this wrapper remains semantic-only. */
    static async semanticSearchGetKeys({ query, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null }: { query: string; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null }): Promise<any> {
        return this.searchKeys({ query, vector, limitOutput, minScore });
    }

    /**
     * Hybrid semantic search returning ranked keys only, restricted by a
     * metadata filter.
     *
     * Same ranking as `semanticSearchGetKeys`, but only items matching
     * `filters` are considered — a hard AND constraint through the same
     * criteria stack as `lookupKeysWhere` (indexed fields, Timestamp,
     * Pointer). Scores stay pure cosine; the filter never boosts, it only
     * restricts. A filter matching nothing resolves with `[]`.
     *
     * A separate method (not a parameter on `semanticSearchGetKeys`) so
     * existing integrations keep their exact signature.
     *
     * @param query - Query text; it may be empty when `vector` is supplied.
     * @param filters - Metadata criteria, same shape as `lookupKeysWhere`.
     * @param vector - Optional precomputed query vector that bypasses text embedding.
     * @param limitOutput - Start/stop over the ranked hits; `{start: 0, stop: 0}`
     *                      (the default) lets the server apply its default top-k (10).
     * @param minScore - Drop hits whose cosine similarity (in [-1, 1]) is below
     *                   this value. Default null (no score filter).
     * @return A promise resolving with ranked hits, each `{__key__, __score__}`.
     */
    /** @deprecated Use `searchKeys` with `filters`; this wrapper remains semantic-only. */
    static async semanticSearchGetKeysWhere({ query, filters, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null }: { query: string; filters: object; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null }): Promise<any> {
        if (!filters || Object.keys(filters).length === 0) {
            throw new Error("No filters provided for hybrid semantic search.");
        }
        return this.searchKeys({ query, filters, vector, limitOutput, minScore });
    }

    /**
     * Semantic (vector similarity) search returning ranked hits with their values.
     *
     * Ranks stored items by how close their embeddings are to the embedding of
     * `query` and returns the value inline with each hit — the key is always
     * included so every value is tagged with its key. Use
     * `semanticSearchGetKeys` when you only need keys + scores.
     *
     * Semantic search must be enabled first (see `Engine.enableSemanticSearch`).
     * The keyspace is embedded in the background as items are written, so
     * results reflect whatever has been embedded so far.
     *
     * @param query - Query text; it may be empty when `vector` is supplied.
     * @param vector - Optional precomputed query vector that bypasses text embedding.
     * @param limitOutput - Start/stop over the ranked hits; `{start: 0, stop: 0}`
     *                      (the default) lets the server apply its default top-k (10).
     * @param minScore - Drop hits whose cosine similarity (in [-1, 1]) is below
     *                   this value. Default null (no score filter).
     * @param withPointers - Whether to include pointers (foreign values) in each
     *                       returned value.
     * @param pointersMetadata - Whether to include pointer metadata in each
     *                           returned value.
     * @return A promise resolving with ranked hits, each
     *         `{__key__, __score__, __value__}` — the same dunder envelope
     *         `lookupValuesWhere` returns with `keyIncluded: true`, plus the score.
     */
    /** @deprecated Use `searchValues`; this wrapper remains semantic-only. */
    static async semanticSearchGetValues({ query, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null, withPointers = false, pointersMetadata = false }: { query: string; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null; withPointers?: boolean; pointersMetadata?: boolean }): Promise<any> {
        return this.searchValues({ query, vector, limitOutput, minScore, withPointers, pointersMetadata });
    }

    /**
     * Hybrid semantic search returning ranked hits with their values,
     * restricted by a metadata filter.
     *
     * Same ranking as `semanticSearchGetValues`, but only items matching
     * `filters` are considered — a hard AND constraint through the same
     * criteria stack as `lookupKeysWhere` (indexed fields, Timestamp,
     * Pointer). Scores stay pure cosine; the filter never boosts, it only
     * restricts. A filter matching nothing resolves with `[]`.
     *
     * A separate method (not a parameter on `semanticSearchGetValues`) so
     * existing integrations keep their exact signature.
     *
     * @param query - Query text; it may be empty when `vector` is supplied.
     * @param filters - Metadata criteria, same shape as `lookupKeysWhere`.
     * @param vector - Optional precomputed query vector that bypasses text embedding.
     * @param limitOutput - Start/stop over the ranked hits; `{start: 0, stop: 0}`
     *                      (the default) lets the server apply its default top-k (10).
     * @param minScore - Drop hits whose cosine similarity (in [-1, 1]) is below
     *                   this value. Default null (no score filter).
     * @param withPointers - Whether to include pointers (foreign values) in each
     *                       returned value.
     * @param pointersMetadata - Whether to include pointer metadata in each
     *                           returned value.
     * @return A promise resolving with ranked hits, each
     *         `{__key__, __score__, __value__}` — the same dunder envelope
     *         `lookupValuesWhere` returns with `keyIncluded: true`, plus the score.
     */
    /** @deprecated Use `searchValues` with `filters`; this wrapper remains semantic-only. */
    static async semanticSearchGetValuesWhere({ query, filters, vector = null, limitOutput = { start: 0, stop: 0 }, minScore = null, withPointers = false, pointersMetadata = false }: { query: string; filters: object; vector?: number[] | null; limitOutput?: { start: number; stop: number }; minScore?: number | null; withPointers?: boolean; pointersMetadata?: boolean }): Promise<any> {
        if (!filters || Object.keys(filters).length === 0) {
            throw new Error("No filters provided for hybrid semantic search.");
        }
        return this.searchValues({ query, filters, vector, limitOutput, minScore, withPointers, pointersMetadata });
    }

    /**
     * Gets the length of the keyspace.
     * @returns A promise that resolves with the length of the keyspace.
     */
    static async getLen(): Promise<any> {
        this.command = "get_len";
        const query = convertToBinaryQuery(this, {});
        return runQuery(this, query);
    }

    /**
     * Removes the keyspace from the store.
     * @returns A promise that resolves with the result of the keyspace removal.
     * */
    static async removeKeyspace(): Promise<any> {
        const query = {
            raw: [
                "remove-keyspace",
                "store", this.store,
                "keyspace", this.keyspace,
                "persistent", this.persistent ? "y" : "n",
            ],
            credentials: [this.username, this.password],
        };
        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Enforces a schema on the store.
     * @param schema - The schema to enforce. Should be an instance of the Schema class.
     * @throws TypeError if the schema is not an instance of Schema.
     * @returns A promise that resolves with the result of the schema enforcement.
     */
    static async enforceSchema(schema: any): Promise<any> {

        function parseType(fieldType: Field): [string, boolean] {

            switch (fieldType.getType()) {
                case "String": return ["String", fieldType.getNullable()];
                case "Number": return ["Number", fieldType.getNullable()];
                case "Boolean": return ["Boolean", fieldType.getNullable()];
                case "Array": return ["Array", fieldType.getNullable()];
                case "Object": return ["Object", fieldType.getNullable()];
                case "Pointer": return ["Pointer", fieldType.getNullable()];
                case "Timestamp": return ["Timestamp", fieldType.getNullable()];
                default: throw new TypeError(`Unsupported field type: ${fieldType.getType()}`);
            }
        }

        let schemaTypes: Record<string, [string, boolean]> = {};

        if (!schema.metadata) {
            throw new TypeError("Schema must have metadata");
        }

        for (const [field, fieldType] of Object.entries(schema.metadata as Record<string, Field>)) {
            schemaTypes[field] = parseType(fieldType);
        }

        const query = {
            raw: [
                "enforce-schema",
                "store", this.store,
                "keyspace", this.keyspace,
                "persistent", this.persistent ? "y" : "n",
                "schema_name", schema.name,
                "schema_content", `${JSON.stringify(schemaTypes)}`
            ],
            credentials: [this.username, this.password],
        };

        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Removes an enforced schema from the store.
     * @param schema - The name of the schema to remove.
     * @returns A promise that resolves with the result of the schema removal.
     */
    static async removeEnforcedSchema(schema: any): Promise<any> {

        if (!schema) {
            throw new TypeError("Schema must be provided");
        }

        const query = {
            raw: [
                "remove-enforced-schema",
                "store", this.store,
                "keyspace", this.keyspace,
                "persistent", this.persistent ? "y" : "n",
                "schema_name", schema.name
            ],
            credentials: [this.username, this.password],
        };

        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Shows the properties of the store.
     * @returns The current instance of GenericKV.
     */
    showStoreProperties(): this {
        return this;
    }

    /**
     * Subscribes to changes in the keyspace.
     * Inherited by InMemory and Persistent - `this.persistent` resolves correctly per subclass.
     * @param callback - A callback function to handle incoming data.
     * @param key - A specific key to subscribe to.
     * @param customKey - A custom key to subscribe to (will be hashed with XXH32).
     * @param onClose - Called once, with the reason, when the subscription ends for any reason
     * other than `stop()`. There is no automatic reconnect: subscribe again, then re-read the
     * data, because changes made in between are not replayed.
     * @returns A promise that resolves with a subscription handle ({ stop() }), or with an error
     * string if the connection could not be opened (`onClose` is not called then).
     */
    static async subscribe({ callback, key, customKey, onClose }: { callback?: (data: any) => void; key?: string; customKey?: string; onClose?: (reason: string) => void }): Promise<any> {
        if (key && customKey) {
            throw new Error("Provide either 'key' or 'customKey', not both.");
        }

        const effectiveKey = customKey ? convertCustomKey(customKey) : (key || null);

        const queryObj = {
            subscribe: true,
            store: this.store,
            keyspace: this.keyspace,
            username: this.username,
            password: this.password,
            persistent: this.persistent,
            key: effectiveKey,
        };

        return await runQuery(this, JSON.stringify(queryObj), callback, true, onClose);
    }
}

export default GenericKV;

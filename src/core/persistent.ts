import { runQuery, convertToBinaryQuery, convertCustomKey, assertNoBlankFieldNames } from '../functions/storeGenericFunctions.js';
import type { ResultOrder } from '../functions/storeGenericFunctions.js';
import GenericKV from '../classes/generic.js';

/**
 * Persistent class that extends GenericKV for persistent keyspace operations.
 * It provides methods for inserting, updating, and retrieving data in a persistent store.
 */
class Persistent extends GenericKV {
    static persistent: boolean = true;
    static distributed: boolean = false;

    keyspace: string;

    constructor(options: { keyspace: string; username: string; password: string;[key: string]: any }) {
        super(options);
        this.keyspace = options.keyspace;
    }


    /**
     * Inserts a value into the persistent store.
     * @param value - The value to insert.
     * @param vector - Optional precomputed vector that bypasses server-side embedding.
     * @return A promise that resolves with the result of the insertion.
     */
    static async insertValue({ value = {}, vector = null, waitForIndex = null }: { value?: any; vector?: number[] | null; waitForIndex?: boolean | null } = {}): Promise<any> {
        assertNoBlankFieldNames(value);
        this.command = "insert_value";
        const query = convertToBinaryQuery(this, { value, semanticVector: vector, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Inserts a custom key into the persistent store.
     * @param customKey - The custom key to insert.
     * @param waitForIndex - Per-request synchronous-index override. `true` → the write
     *   returns only after its secondary indexes are updated (read-your-writes); `false`
     *   → fire-and-forget indexing; `null` (default) → use the DB-wide default (see
     *   `Engine.enable/disableWaitForIndex`). Applies to persistent writes.
     * @return A promise that resolves with the result of the insertion.
     */
    static async insertCustomKey({ customKey, waitForIndex = null }: { customKey: string; waitForIndex?: boolean | null }): Promise<any> {
        if (!customKey) {
            throw new Error("No key provided");
        }
        this.command = "insert_custom_key";
        const query = convertToBinaryQuery(this, { key: convertCustomKey(customKey), waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Inserts a custom key-value pair into the persistent store.
     * @param customKey - The custom key for the value.
     * @param value - The value to insert.
     * @param vector - Optional precomputed vector that bypasses server-side embedding.
     * @param waitForIndex - Per-request synchronous-index override; null (default) uses the DB-wide default.
     * @return A promise that resolves with the result of the insertion.
     */
    static async insertCustomKeyValue({ customKey, value = {}, vector = null, waitForIndex = null }: { customKey: string; value?: any; vector?: number[] | null; waitForIndex?: boolean | null }): Promise<any> {
        if (!customKey) {
            throw new Error("No key provided");
        }
        assertNoBlankFieldNames(value);
        this.command = "insert_custom_key_value";
        const query = convertToBinaryQuery(this, { key: convertCustomKey(customKey), value, semanticVector: vector, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Updates a value in the persistent store.
     * @param key - The key for the value to update.
     * @param customKey - The custom key for the value to update.
     * @param value - The new value to set.
     * @param vector - Optional replacement precomputed vector.
     * @param waitForIndex - Per-request synchronous-index override; null (default) uses the DB-wide default.
     * @return A promise that resolves with the result of the update.
     */
    static async updateValue({ key = "", customKey = null, value = {}, vector = null, waitForIndex = null }: { key?: string; customKey?: string | null; value?: any; vector?: number[] | null; waitForIndex?: boolean | null } = {}): Promise<any> {

        const effectiveKey = customKey ? convertCustomKey(customKey) : key;
        if (!effectiveKey) {
            throw new Error("No key provided");
        }

        assertNoBlankFieldNames(value);
        this.command = "update_value";
        const query = convertToBinaryQuery(this, { key: effectiveKey, value, semanticVector: vector, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Inserts multiple key-value pairs into the persistent store in bulk.
     * @param bulk - An array of key-value pairs to insert.
     * @param vectors - Optional precomputed vectors paired with `bulk` by position.
     * @param waitForIndex - Per-request synchronous-index override; null (default) uses the DB-wide default.
     * @return A promise that resolves with the result of the bulk insertion.
     */
    static async insertBulk({ bulk = [], vectors = [], waitForIndex = null }: { bulk?: any[]; vectors?: number[][]; waitForIndex?: boolean | null } = {}): Promise<any> {
        if (!bulk || bulk.length === 0) {
            throw new Error("No values provided");
        }
        assertNoBlankFieldNames(...bulk);
        this.command = "insert_bulk";
        const query = convertToBinaryQuery(this, { bulkValues: bulk, semanticVectorList: vectors, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Retrieves keys from the persistent store based on provided options.
     * @param limitOutput - An object specifying the start and stop limits for output.
     * @param latestVolume - A boolean indicating whether to retrieve keys from the latest volume.
     * @param volumes - An array of volume names to retrieve keys from.
     * @returns A promise that resolves with the retrieved keys.
     */
    static async getKeys({ limitOutput = { start: 0, stop: 0 }, order = null, latestVolume = false, volumes = [] }: { limitOutput?: { start: number; stop: number }; order?: ResultOrder | null; latestVolume?: boolean; volumes?: string[] } = {}): Promise<any> {

        if ((!volumes || volumes.length === 0) && !latestVolume && (!limitOutput || (limitOutput.start === 0 && limitOutput.stop === 0))) {
            throw new Error("Please provide volumes/latest volume or limit.");
        }

        this.command = "get_keys";
        const query = convertToBinaryQuery(this, { limitOutput, order, latestVolume, volumes });
        return runQuery(this, query);
    }

    /**
     * Compatibility API for cache updates. Compression is immutable after
     * keyspace creation and the supplied value must match the existing setting.
     * Prefer updateCache when only cache capacity changes.
     * Omitting compression performs a cache-only update.
     * @return A promise that resolves with the result of the update.
     */
    static async updateCacheAndCompression({ cache, compression }: { cache?: number; compression?: boolean } = {}): Promise<any> {

        if (!this.persistent) {
            throw new Error("Cache and compression settings can only be updated for persistent keyspaces.");
        }

        const cacheValue = cache !== undefined ? cache.toString() : "0";
        const raw = [
                "update-cache-compression",
                "store", this.store,
                "keyspace", this.keyspace,
                "cache", cacheValue
            ];
        if (compression !== undefined) raw.push("compression", compression ? "y" : "n");
        const query = {
            raw,
            credentials: [this.username, this.password],
        };
        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Updates cache capacity. Compression is immutable after keyspace creation.
     */
    static async updateCache({ cache }: { cache?: number } = {}): Promise<any> {
        if (!this.persistent) {
            throw new Error("Cache settings can only be updated for persistent keyspaces.");
        }
        const query = {
            raw: [
                "update-cache-compression",
                "store", this.store,
                "keyspace", this.keyspace,
                "cache", cache !== undefined ? cache.toString() : "0"
            ],
            credentials: [this.username, this.password],
        };
        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Creates a keyspace in the persistent store.
     * @param options - Optional cache (number) and compression (boolean) settings.
     * @return A promise that resolves with the result of the keyspace creation.
     */
    static async createKeyspace({ cache, compression, semantic = true }: { cache?: number; compression?: boolean; semantic?: boolean } = {}): Promise<any> {

        const cacheValue = cache !== undefined ? cache.toString() : "0";
        const compressionValue = compression === true ? "y" : "n";

        const raw = [
                "create-keyspace",
                "store", this.store,
                "keyspace", this.keyspace,
                "persistent", this.persistent ? "y" : "n",
                "distributed", this.distributed ? "y" : "n",
                "cache", cacheValue,
                "compression", compressionValue
            ];
        if (!semantic) raw.push("semantic", "off");
        const query = {
            raw,
            credentials: [this.username, this.password],
        };
        return await runQuery(this, JSON.stringify(query));
    }

};

/**
 * PersistentDistributed class that extends Persistent for distributed persistent keyspace operations.
 * It provides methods for distributed operations in a persistent store.
 */
class PersistentDistributed extends Persistent {
    static distributed: boolean = true;
};

export { Persistent, PersistentDistributed };

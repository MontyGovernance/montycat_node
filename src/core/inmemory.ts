
import { runQuery, convertToBinaryQuery, convertCustomKey, assertNoBlankFieldNames } from '../functions/storeGenericFunctions.js';
import GenericKV from '../classes/generic.js';

/**
 * InMemory class that extends GenericKV for in-memory keyspace operations.
 * It provides methods for inserting, updating, and retrieving data in an in-memory store.
 */
class InMemory extends GenericKV {

    static persistent: boolean = false;
    static distributed: boolean = false;

    /**
     * Creates a keyspace in the in-memory store.
     * @returns A promise that resolves with the result of the keyspace creation.
     */
    static async createKeyspace({ semantic = true }: { semantic?: boolean } = {}): Promise<any> {
        const raw = [
            "create-keyspace",
            "store", this.store,
            "keyspace", this.keyspace,
            "persistent", this.persistent ? "y" : "n",
            "distributed", this.distributed ? "y" : "n"
        ];
        if (!semantic) raw.push("semantic", "off");
        const query = {
            raw,
            credentials: [this.username, this.password],
        };
        return await runQuery(this, JSON.stringify(query));
    }

    /**
     * Snapshots the current state of the in-memory keyspace.
     * @returns A promise that resolves with the result of the snapshot operation.
     */
    static async doSnapshotsForKeyspace(): Promise<any> {

        if (this.persistent) {
            throw new Error("Snapshots are not allowed on persistent keyspaces");
        }

        const query = {
            raw: [
                "do-snapshots-for-keyspace",
                "store", this.store,
                "keyspace", this.keyspace,
            ],
            credentials: [this.username, this.password],
        };
        return runQuery(this, JSON.stringify(query));
    }

    /**
     * Cleans up snapshots for the in-memory keyspace.
     * @returns A promise that resolves with the result of the cleanup operation.
     */
    static async cleanSnapshotsForKeyspace(): Promise<any> {

        if (this.persistent) {
            throw new Error("Snapshots are not allowed on persistent keyspaces");
        }

        const query = {
            raw: [
                "clean-snapshots-for-keyspace",
                "store", this.store,
                "keyspace", this.keyspace,
            ],
            credentials: [this.username, this.password],
        };
        return runQuery(this, JSON.stringify(query));
    }

    /**
     * Stops snapshots for the in-memory keyspace.
     * @returns A promise that resolves with the result of stopping snapshots.
     */
    static async stopSnapshotsForKeyspace(): Promise<any> {

        if (this.persistent) {
            throw new Error("Snapshots are not allowed on persistent keyspaces");
        }

        const query = {
            raw: [
                "stop-snapshots-for-keyspace",
                "store", this.store,
                "keyspace", this.keyspace,
            ],
            credentials: [this.username, this.password],
        };
        return runQuery(this, JSON.stringify(query));
    }

    /**
     * Inserts a value into the in-memory store.
     * @param value - The value to insert.
     * @param vector - Optional precomputed vector that bypasses server-side embedding.
     * @param expireSec - The expiration time in seconds for the value.
     * @return A promise that resolves with the result of the insertion.
     * */
    static async insertValue({ value = {}, vector = null, expireSec = 0, waitForIndex = null }: { value?: any; vector?: number[] | null; expireSec?: number; waitForIndex?: boolean | null } = {}): Promise<any> {
        assertNoBlankFieldNames(value);
        this.command = "insert_value";
        const query = convertToBinaryQuery(this, { value, semanticVector: vector, expireSec, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Inserts a custom key into the in-memory store.
     * @param customKey - The custom key for the value.
     * @param expireSec - The expiration time in seconds for the value.
     * @param waitForIndex - Per-request synchronous-index override. No-op for in-memory
     *   keyspaces (snapshot-driven indexing); present for API symmetry with the persistent
     *   variant, where it takes effect.
     * @return A promise that resolves with the result of the insertion.
     */
    static async insertCustomKey({ customKey, expireSec = 0, waitForIndex = null }: { customKey: string; expireSec?: number; waitForIndex?: boolean | null }): Promise<any> {
        if (!customKey) {
            throw new Error("No key provided");
        }
        this.command = "insert_custom_key";
        const query = convertToBinaryQuery(this, { key: convertCustomKey(customKey), expireSec, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Inserts a custom key-value pair into the in-memory store.
     * @param customKey - The custom key for the value.
     * @param value - The value to insert.
     * @param vector - Optional precomputed vector that bypasses server-side embedding.
     * @param expireSec - The expiration time in seconds for the value.
     * @param waitForIndex - Per-request synchronous-index override; no-op for in-memory.
     * @return A promise that resolves with the result of the insertion.
     */
    static async insertCustomKeyValue({ customKey, value = {}, vector = null, expireSec = 0, waitForIndex = null }: { customKey: string; value?: any; vector?: number[] | null; expireSec?: number; waitForIndex?: boolean | null }): Promise<any> {
        assertNoBlankFieldNames(value);
        this.command = "insert_custom_key_value";
        const query = convertToBinaryQuery(this, { key: convertCustomKey(customKey), value, semanticVector: vector, expireSec, waitForIndex });
        return runQuery(this, query);
    }

    /**
     * Updates a value in the in-memory store.
     * @param key - The key for the value to update.
     * @param customKey - The custom key for the value to update.
     * @param value - The new value to set.
     * @param vector - Optional replacement precomputed vector.
     * @param expireSec - The expiration time in seconds for the value.
     * @param waitForIndex - Per-request synchronous-index override; no-op for in-memory.
     * @return A promise that resolves with the result of the update.
     */
    static async updateValue({ key = "", customKey = null, value = {}, vector = null, expireSec = 0, waitForIndex = null }: { key?: string; customKey?: string | null; value?: any; vector?: number[] | null; expireSec?: number; waitForIndex?: boolean | null } = {}): Promise<any> {

        const effectiveKey = customKey ? convertCustomKey(customKey) : key;
        if (!effectiveKey) {
            throw new Error("No key provided");
        }

        assertNoBlankFieldNames(value);
        this.command = "update_value";
        const query = convertToBinaryQuery(this, { key: effectiveKey, value, semanticVector: vector, expireSec, waitForIndex });
        return runQuery(this, query);
    }

    /**
        * Inserts a bulk of values into the in-memory store.
        * @param bulk - An array of values to insert.
        * @param vectors - Optional precomputed vectors paired with `bulk` by position.
        * @param expireSec - The expiration time in seconds for the values.
        * @param waitForIndex - Per-request synchronous-index override; no-op for in-memory.
        * @return A promise that resolves with the result of the insertion.
     */
    static async insertBulk({ bulk = [], vectors = [], expireSec = 0, waitForIndex = null }: { bulk?: any[]; vectors?: number[][]; expireSec?: number; waitForIndex?: boolean | null } = {}): Promise<any> {
        if (!bulk || bulk.length === 0) {
            throw new Error("No values provided");
        }
        assertNoBlankFieldNames(...bulk);
        this.command = "insert_bulk";
        const query = convertToBinaryQuery(this, { bulkValues: bulk, semanticVectorList: vectors, expireSec, waitForIndex });
        return runQuery(this, query);
    }


    /**
     * Gets keys from the in-memory store.
     * @returns A promise that resolves with the retrieved keys.
     */
    static async getKeys({ volumes = [], latestVolume = false }: { volumes?: string[], latestVolume?: boolean } = {}): Promise<any> {

        if ((!volumes || volumes.length === 0) && !latestVolume) {
            throw new Error("Please provide volumes/latest volume.");
        }

        this.command = "get_keys";
        const query = convertToBinaryQuery(this, { volumes, latestVolume });
        return runQuery(this, query);
    }
};

/**
 * InMemoryDistributed class that extends InMemory for distributed in-memory keyspace operations.
 * It provides methods for distributed operations in an in-memory store.
 */
class InMemoryDistributed extends InMemory {
    static distributed: boolean = true;
};

export { InMemory, InMemoryDistributed };

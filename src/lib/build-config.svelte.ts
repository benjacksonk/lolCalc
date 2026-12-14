import { Cloner, NumberMap, StatType } from './core.svelte';
import { Item, Quest, Rune, RuneTree, Runestone, Shard } from './catalog.svelte';
import type { Affector } from './catalog.svelte';

export class ItemSlot extends Cloner<ItemSlot> {
    item = $state(Item.nothing);
    rank = $state(0);

    constructor(blueprint: ItemSlot|null = null, newValues: Partial<ItemSlot> = {}) {
        super();
        this.initializeFrom(blueprint, newValues);
    }

    protected createClonePrototype(): ItemSlot {
        return new ItemSlot();
    }
}

export type ItemSlotSet
= [ ItemSlot, ItemSlot, ItemSlot, ItemSlot, ItemSlot, ItemSlot ];

export class RuneSet extends Cloner<RuneSet> {
    private _primaryTree = $state<RuneTree>(RuneTree.all[1]);
    private _secondaryTree = $state<RuneTree>(RuneTree.all[2]);
    private _primaries = $state<[Rune, Rune, Rune, Rune]>([Rune.nothing, Rune.nothing, Rune.nothing, Rune.nothing]);
    private _secondaries = $state<[Rune, Rune]>([Rune.nothing, Rune.nothing]);
    private _shards = $state<[Rune, Rune, Rune]>([Rune.nothing, Rune.nothing, Rune.nothing]);

    constructor(blueprint: RuneSet|null = null) {
        super();
        this.initializeFrom(blueprint);
    }

    protected createClonePrototype(): RuneSet {
        return new RuneSet();
    }

    get equippedRunes(): ReadonlyArray<Rune> { return [...this._primaries, ...this._secondaries, ...this._shards].filter(rune => rune != Rune.nothing); }

    get primaries(): ReadonlyArray<Runestone> { return this._primaries; }
    
    togglePrimaryRune(rune: Runestone) {
        const targetTree = rune.branch?.tree;

        if (!targetTree) {
            return;
        }

        if (this.primaryTree != targetTree) {
            this.primaryTree = targetTree;
        }
        
        if (this._primaries.includes(rune)) {
            this._primaries[this._primaries.indexOf(rune)] = Rune.nothing;
        }
        else {
            this._primaries[targetTree.branches.findIndex(branch => branch.runes.includes(rune))] = rune;
        }
    }
    
    get secondaries(): ReadonlyArray<Runestone> { return this._secondaries; }
    
    toggleSecondaryRune(rune: Runestone) {
        const targetTree = rune.branch?.tree;

        if (!targetTree) {
            return;
        }

        if (this.secondaryTree != targetTree) {
            this.secondaryTree = targetTree;
        }
        
        if (this._secondaries.includes(rune)) {
            this._secondaries[this._secondaries.indexOf(rune)] = Rune.nothing;
        }
        else {
            let validSlotIndex = this._secondaries.findIndex(sibling => sibling.branch == rune.branch);

            if (validSlotIndex == -1) {
                validSlotIndex = this._secondaries.findIndex(slot => slot == Rune.nothing);
            }

            if (validSlotIndex != -1) {
                this._secondaries[validSlotIndex] = rune;
            }

            this._secondaries.sort((a, b) => {
                const aIndex = a.branch?.tree.branches.findIndex(branch => branch == a.branch) ?? -1;
                const bIndex = b.branch?.tree.branches.findIndex(branch => branch == b.branch) ?? -1;
                return aIndex - bIndex;
            });
        }
    }

    get shards(): ReadonlyArray<Rune> { return this._shards; }

    toggleShard(shard: Shard) {
        const targetTree = shard.branch?.tree;

        if (!targetTree) {
            return;
        }
        
        if (this._shards.includes(shard)) {
            this._shards[this._shards.indexOf(shard)] = Rune.nothing;
        }
        else {
            this._shards[targetTree.branches.findIndex(branch => branch.runes.includes(shard))] = shard;
        }
    }

    get primaryTree() { return this._primaryTree; }
    set primaryTree(tree: RuneTree) {
        if (tree === this.primaryTree) {
            return;
        }

        this._primaries = [Rune.nothing, Rune.nothing, Rune.nothing, Rune.nothing];
        
        if (tree === this.secondaryTree) {
            const oldTree = this._primaryTree;
            this._primaryTree = tree;
            this.secondaryTree = oldTree;
        }
        else {
            this._primaryTree = tree;
        }
    }

    get secondaryTree() { return this._secondaryTree; }
    set secondaryTree(tree: RuneTree) {
        if (tree === this.secondaryTree) {
            return;
        }

        this._secondaries = [Rune.nothing, Rune.nothing];
        
        if (tree === this.primaryTree) {
            const oldTree = this._secondaryTree;
            this._secondaryTree = tree;
            this.primaryTree = oldTree;
        }
        else {
            this._secondaryTree = tree;
        }
    }
}

export class BuildConfig extends Cloner<BuildConfig> {
    itemSlots = $state([
        new ItemSlot(), new ItemSlot(), new ItemSlot(),
        new ItemSlot(), new ItemSlot(), new ItemSlot()
    ]);
    runeSet = $state(new RuneSet());
    quest = $state(Quest.nothing);
    affectorQueue = $state(new Array<Affector>());
    private cachedTotalCost?: { items: readonly Item[]; runes: readonly Rune[]; value: number };
    private cachedBuildStats?: { affectors: readonly Affector[]; value: NumberMap<StatType> };
    
    constructor(blueprint?: BuildConfig, newValues: Partial<BuildConfig> = {}) {
        super();
        this.initializeFrom(blueprint, newValues);
    }

    protected createClonePrototype(): BuildConfig {
        return new BuildConfig();
    }

    protected override afterClone(): void {
        // Aggregates depend on mutable item, rune, quest, and rank state. A clone
        // therefore starts with no inherited cached cost or stat value.
        this.cachedTotalCost = undefined;
        this.cachedBuildStats = undefined;
    }

    get items(): Item[] {
        return this.itemSlots
            .map(itemSlot => itemSlot.item)
            .filter(item => item !== Item.nothing);
    }

    get totalCost(): number {
        const items = this.items;
        const runes = this.runeSet.equippedRunes;
        const cached = this.cachedTotalCost;
        if (
            cached
            && cached.items.length === items.length
            && cached.items.every((item, index) => item === items[index])
            && cached.runes.length === runes.length
            && cached.runes.every((rune, index) => rune === runes[index])
        ) {
            return cached.value;
        }

        let cost = items.reduce((total, item) => total + item.price, 0);

        const boots = Item.findByName("Boots");
        if (boots) {
            let hasBoots = items.some(item => item == boots || item.ingredients.includes(boots));
            let hasMagicalFootwear = runes.some(rune => rune.name.toLowerCase().includes("footwear"));
            if (hasBoots && hasMagicalFootwear) {
                cost -= boots.price;
            }
        }

        this.cachedTotalCost = { items, runes: [...runes], value: cost };
        return cost;
    }

    get buildStats(): NumberMap<StatType> {
        const affectors = [...this.items, ...this.runeSet.equippedRunes, this.quest];
        const cached = this.cachedBuildStats;
        if (
            cached
            && cached.affectors.length === affectors.length
            && cached.affectors.every((affector, index) => affector === affectors[index])
        ) {
            return cached.value;
        }

        const value = NumberMap.sumPerKey(...affectors.map(affector => affector.stats));
        this.cachedBuildStats = { affectors, value };
        return value;
    }
}

import { AdaptiveType, Damage, DamageType, Noncloneable, NumberMap, StatType } from './core.svelte';
import type { GameConfig } from './types.svelte';
import { initializeChampionCatalog, initializeItemCatalog, initializeRuneCatalog } from './catalog-data.svelte';

type EffectImplement = (gameConfig: GameConfig) => GameConfig;

export class Effect extends Noncloneable {
    readonly implement: EffectImplement; // implement/process
    readonly aftereffects: Effect[];

    constructor(
        implementation: EffectImplement,
        ...aftereffects: Effect[]
    ) {
        super();
        this.implement = implementation;
        this.aftereffects = aftereffects;
    }
    
    static createDamageEffect(
        damageType: DamageType, 
        baseAmount: number, 
        ratios: [StatType, number][],
        ...aftereffects: Effect[]
    ): Effect {
        return new Effect(
            (gameConfig: GameConfig): GameConfig => {
                let recentDamageAmountRaw: number
                = ratios.map(statRatio => gameConfig.playerStatsPostEval.get(statRatio[0]) * statRatio[1])
                .reduce((a,b) => a + b, baseAmount);

                let resolvedDamageType = damageType;
                if (resolvedDamageType === DamageType.Adaptive) {
                    switch (gameConfig.playerAdaptiveType) {
                        case AdaptiveType.Magic:
                            resolvedDamageType = DamageType.Magic;
                            break;
                        case AdaptiveType.Physical:
                            resolvedDamageType = DamageType.Physical;
                            break;
                        default:
                            resolvedDamageType = DamageType.True;
                            break;
                    }
                }
                
                let recentDamage: Damage;
                switch (resolvedDamageType) {
                    case DamageType.Magic:
                        recentDamage = new Damage(0, 0, recentDamageAmountRaw);
                        break;
                    case DamageType.Physical:
                        recentDamage = new Damage(0, recentDamageAmountRaw, 0);
                        break;
                    default:
                        recentDamage = new Damage(recentDamageAmountRaw, 0, 0);
                        break;
                }

                recentDamage = gameConfig.calculateEffectiveDamage(recentDamage);

                return gameConfig.transition({
                    damageAggregate: gameConfig.damageAggregate + recentDamage.total
                });
            },
            ...aftereffects
        )
    }
}

export interface Entity {
    name: string;
    icon: string;
}

export class Affector extends Noncloneable implements Entity {
    readonly name: string;
    readonly icon: string;
    stats: NumberMap<StatType>;
    effectsPerRank: Effect[][];

    constructor(
        name: string, 
        icon: string,
        stats: Iterable<readonly [StatType,number]> = [],
        effectsPerRank: Effect[][] = []
    ) {
        super();
        this.name = name;
        this.icon = icon == "" ? "communitydragon-img/missing.png" : icon;
        this.stats = new NumberMap(stats);
        this.effectsPerRank = effectsPerRank;
    }

    static allBasicAffectors = [
        new Affector("Basic Attack", "https://wiki.leagueoflegends.com/en-us/images/Attack_damage_icon.png", [], [
            [
                Effect.createDamageEffect(
                    DamageType.Physical, 
                    0,
                    [[StatType.AttackDamageTotal, 1]]
                )
            ],
        ]),
        new Affector("Ignite", "https://wiki.leagueoflegends.com/en-us/images/Ignite.png", [], [
            [
                new Effect((gameConfig: GameConfig): GameConfig => {
                    let levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                    let lateLevelUps = Math.max(0, levelUps - 4);
                    let earlyLevelUps = levelUps - lateLevelUps;
                    let trueDamage = 70 + (20 * earlyLevelUps) + (25 * lateLevelUps);
                    
                    return gameConfig.transition({
                        damageAggregate: gameConfig.damageAggregate + trueDamage
                    });
                })
            ],
        ]),
    ] as const;
}

export class Ability extends Affector {
    constructor(...affectorParams: ConstructorParameters<typeof Affector>) {
        super(...affectorParams);
    }
}

export class Quest extends Affector {
    constructor(...params: ConstructorParameters<typeof Affector>) {
        super(...params);
        Quest.all.push(this);
    }

    static readonly all: Quest[] = [];
    static readonly nothing = new Quest("Nothing", "", []);
    static readonly top = new Quest("Top Lane", "https://wiki.leagueoflegends.com/en-us/images/Top_icon.png", []);
    static readonly jungle = new Quest("Jungle", "https://wiki.leagueoflegends.com/en-us/images/Jungle_icon.png", []);
    static readonly mid = new Quest(
        "Mid Lane", 
        "https://wiki.leagueoflegends.com/en-us/images/Middle_icon.png", 
        [[StatType.AbilityPowerAmpRatio, 0.08], [StatType.AttackDamageBonusFlatAmpRatio, 0.08]]
    );
    static readonly bot = new Quest("Bot Lane", "https://wiki.leagueoflegends.com/en-us/images/Bottom_icon.png", []);
    static readonly support = new Quest("Support", "https://wiki.leagueoflegends.com/en-us/images/Support_icon.png", []);
}

export type ItemData = {
    name: string,
    description: string,
    colloq: string,
    plaintext: string,
    specialRecipe: number|null,
    from: string[],
    into: string[],
    image: {
        full: string,
        sprite: string,
        group: string,
        x: number,
        y: number,
        w: number,
        h: number
    },
    gold: {
        base: number,
        purchasable: boolean,
        total: number,
        sell: number,
    },
    tags: string[],
    maps: { [key: string]: boolean },
    stats: { [key: string]: number },
    depth: number,
}

export class Item extends Affector {
    readonly id: number;
    readonly price: number;
    readonly specialRecipe: number|null;
    readonly from: number[];
    readonly into: number[];
    private cachedDepth?: number;
    private cachedIngredients?: Item[];
    private static readonly byId = new Map<number, Item>();
    private static readonly byName = new Map<string, Item>();

    constructor(itemData: ItemData, id: number = -1) {
        const imageFull = itemData.image.full;
        const imageURL = imageFull == "" ? "" : imageFull.startsWith("http") ? imageFull : `dragontail-img/item/${imageFull}`;
        
        const statTypes = new Set(Object.values(StatType));

        const validStats = 
        Object.entries(itemData.stats)
        .filter(([key]) => statTypes.has(key as StatType))
        .map(([key, value]) => [key as StatType, value] as [StatType, number]);

        super(itemData.name, imageURL, validStats);

        this.id = id;
        this.price = itemData.gold.total;
        this.from = itemData.from?.map(Number) ?? [];
        this.into = itemData.into?.map(Number) ?? [];
        this.specialRecipe = itemData.specialRecipe;
    }

    static readonly nothing = new Item({
        name: "Nothing",
        description: "",
        colloq: "",
        plaintext: "",
        specialRecipe: null,
        from: [],
        into: [],
        image: {
            full: "",
            sprite: "",
            group: "",
            x: 0,
            y: 0,
            w: 0,
            h: 0
        },
        gold: {
            base: 0,
            purchasable: true,
            total: 0,
            sell: 0,
        },
        tags: [],
        maps: {},
        stats: {},
        depth: 1
    });

    static readonly all: Item[] = [];

    // Depth and ingredient resolution run repeatedly during build calculations;
    // rebuild this identity index once after the catalog is fully initialized.
    static rebuildCatalogIndex(): void {
        this.byId.clear();
        this.byName.clear();
        for (const item of this.all) {
            this.byId.set(item.id, item);
            this.byName.set(item.name, item);
        }
    }

    static findById(id: number): Item|undefined {
        return this.byId.get(id);
    }

    static findByName(name: string): Item|undefined {
        return this.byName.get(name);
    }

    get depth(): number {
        if (this.cachedDepth !== undefined) {
            return this.cachedDepth;
        }

        const depthOfSpecialRecipeComponent 
        = this.specialRecipe == null ? 0 : 
        (Item.findById(this.specialRecipe)?.depth ?? 1);

        const maxDepthOfComponents 
        = this.from
        .map(id => Item.findById(id)?.depth ?? 1)
        .reduce((a,b) => Math.max(a,b), depthOfSpecialRecipeComponent);

        this.cachedDepth = 1 + maxDepthOfComponents;
        return this.cachedDepth;
    }

    get ingredients(): Item[] {
        if (this.cachedIngredients !== undefined) {
            return this.cachedIngredients;
        }

        const directIngredients = this.from
            .map(id => Item.findById(id))
            .filter((item): item is Item => item !== undefined);
        this.cachedIngredients = directIngredients.flatMap(item => [item, ...item.ingredients]);
        return this.cachedIngredients;
    }
}

initializeItemCatalog();

export type RuneData = {
    id: number,
    key: string,
    icon: string,
    name: string,
    shortDesc: string,
    longDesc: string,
}

export type RuneTreeData = {
    id: number,
    key: string,
    icon: string,
    name: string,
    slots: { runes: RuneData[] }[],
}

export class Rune extends Affector {
    branch: RuneBranch|null;

    constructor(branch: RuneBranch|null, runeParams: RuneData|ConstructorParameters<typeof Affector>) {
        if (Rune.isRuneData(runeParams)) {
            super(runeParams.name, (runeParams.icon == "" ? "" : `dragontail-img/${runeParams.icon}`));
        }
        else {
            super(...runeParams);
        }

        this.branch = branch;
        Rune.all.push(this);
    }

    static readonly all: Rune[] = [];
    static readonly nothing = new Rune(
        null, 
        (["Nothing", ""] as ConstructorParameters<typeof Affector>)
    );

    private static isRuneData(obj: RuneData|ConstructorParameters<typeof Affector>): obj is RuneData {
        return !Array.isArray(obj)
            && typeof obj === "object"
            && "id" in obj
            && "key" in obj
            && "icon" in obj
            && "name" in obj
            && "shortDesc" in obj
            && "longDesc" in obj;
    }
}

export class Runestone extends Rune {
}

export class Keystone extends Runestone {
}

export class Shard extends Rune {
}

export class RuneBranch<T extends Rune = Rune> extends Noncloneable {
    readonly tree: RuneTree;
    readonly runes: T[] = [];

    constructor(tree: RuneTree) {
        super();
        this.tree = tree;
    }
}

export class RuneTree<T extends Rune = Rune> extends Noncloneable {
    readonly id: number;
    readonly icon: string;
    readonly name: string;
    readonly branches: RuneBranch[] = [];

    constructor(id: number, name: string, icon: string) {
        super();
        this.id = id;
        this.name = name;
        this.icon = icon;
        RuneTree.all.push(this);
    }

    static readonly all: RuneTree[] = [];

    private static shardTreeValue: RuneTree | undefined;
    private static runestoneTreesValue: RuneTree[] = [];

    static get shardTree(): RuneTree { return this.shardTreeValue!; }
    static get runestoneTrees(): readonly RuneTree[] { return this.runestoneTreesValue; }

    static initializeCatalog(shardTree: RuneTree, runestoneTrees: RuneTree[]): void {
        this.shardTreeValue = shardTree;
        this.runestoneTreesValue = runestoneTrees;
    }

}

initializeRuneCatalog();

export class Champion extends Noncloneable implements Entity {
    readonly name: string;
    readonly icon: string;
    readonly adaptiveType: AdaptiveType;
    readonly statsLv1: NumberMap<StatType>;
    readonly statGrowthCoefficients: NumberMap<StatType>;
    readonly abilities: Ability[];

    constructor(
        name: string,
        icon: string,
        adaptiveType: AdaptiveType,
        statsLv1: Iterable<readonly [StatType, number]>,
        statGrowthCoefficients: Iterable<readonly [StatType, number]>,
        abilities: Ability[],
    ) {
        super();
        this.name = name;
        this.icon = icon;
        this.adaptiveType = adaptiveType;
        this.statsLv1 = new NumberMap<StatType>(statsLv1);
        this.statGrowthCoefficients = new NumberMap<StatType>(statGrowthCoefficients);
        this.abilities = abilities;

        Champion.all.push(this);
    }

    static readonly all: Champion[] = [];

    static readonly champs: Record<string, Champion> = {};

    statsAtLv(level: number): NumberMap<StatType> {
        let champLevelUps = Math.max(0, level - 1);
        let growthCoeffecient = champLevelUps * (0.7025 + (0.0175 * champLevelUps));

        const growthStats = new NumberMap(
            Array.from(this.statGrowthCoefficients, ([statType, coefficient]) =>
                [statType, coefficient * growthCoeffecient] as [StatType, number]
            )
        );
        
        let baseStats 
        = NumberMap.sumPerKey(
            this.statsLv1, 
            growthStats,
            new NumberMap<StatType>([[StatType.ChampionLevelUps, champLevelUps]]), 
        );

        return baseStats;
    }
}

initializeChampionCatalog();

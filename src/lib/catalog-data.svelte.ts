import itemsJSON from '$lib/dragontail-data/en_US/item.json';
import runeTreesJSON from '$lib/dragontail-data/en_US/runesReforged.json';
import { AdaptiveType, Damage, DamageType, NumberMap, StatType } from './core.svelte';
import {
    Ability, Champion, Effect, Item, Keystone, Rune, RuneBranch, RuneTree,
    Runestone, Shard, type ItemData, type RuneTreeData
} from './catalog.svelte';
import type { GameConfig } from './game-config.svelte';

export function initializeItemCatalog(): void {
    const catalogItems = (() => {
        try {
            const filterTags: string[] = [
                "Boots", 
                "BootsOfSpeed", 
                "Consumable", 
                "SpellDamage",
            ];

            const filterStats: string[] = [
                "FlatMagicDamageMod",
            ];

            // Imported JSON is immutable catalog data in this application; cloneValue
            // and JSON deep cloning would only add startup allocations.
            const itemsObject = itemsJSON as unknown as {
                data: Record<string, ItemData>;
            };

            let riftItemDataEntries: [string, ItemData][] 
            = Object.entries<ItemData>(itemsObject["data"])
            .filter(([id, itemData]) => itemData.maps["11"] && id.length <= 4 && itemData.name != "Slightly Magical Footwear");

            // Parse item descriptions to set their stat data accordingly.
            riftItemDataEntries.forEach(([id, itemData]) => {
                itemData.description
                .match(/<stats>(?<content>[\s\S]*?)<\/stats>/)?.groups?.content
                .split("<br>")
                .forEach(s => {
                    let valueString = s.match(/<attention>(?<content>[\s\S]*?)<\/attention>/)?.groups?.content;

                    if (valueString != undefined) {
                        let amount: number;
                        let statName: string;

                        if (valueString.endsWith("%")) {
                            amount = parseFloat(valueString.slice(0, -1)) / 100;
                            statName = `% ${s.split("</attention>")[1].trim()}`;
                        }
                        else {
                            amount = parseFloat(valueString);
                            statName = s.split("</attention>")[1].trim();
                        }

                        itemData.stats[statName] = amount;
                    }
                });
            });

            let primaryItemDataEntries: [string, ItemData][] 
            = riftItemDataEntries.filter(([id, itemData]) => 
                filterTags.some(tag => itemData.tags.includes(tag)) || filterStats.some(stat => Object.keys(itemData.stats).includes(stat)) 
                && (itemData.gold.purchasable || itemData.specialRecipe != null)
            );

            let secondaryItemDataEntries: [string, ItemData][]
            = riftItemDataEntries.filter(([id, itemData]) => 
                !primaryItemDataEntries.some(([pid, pitemData]) => id === pid) && 
                primaryItemDataEntries.some(([pid, pitemData]) => pitemData.specialRecipe == Number.parseInt(id) || itemData.specialRecipe == Number.parseInt(pid) || itemData.into?.includes(pid) || pitemData.from?.includes(id))
            );

            let tertiaryItemDataEntries: [string, ItemData][]
            = riftItemDataEntries.filter(([id, itemData]) => 
                !primaryItemDataEntries.some(([pid, pitemData]) => id === pid) 
                && !secondaryItemDataEntries.some(([sid, sitemData]) => id === sid) 
                && secondaryItemDataEntries.some(([sid, sitemData]) => sitemData.specialRecipe == Number.parseInt(id) || itemData.specialRecipe == Number.parseInt(sid) || itemData.into?.includes(sid) || sitemData.from?.includes(id))
            );

            let relevantItems = 
            [...primaryItemDataEntries, ...secondaryItemDataEntries, ...tertiaryItemDataEntries];

            const items: Item[] = (() => {
                let itemMap: { [key: string]: Item } 
                = relevantItems.reduce((acc, [id, itemData]) => {
                    acc[itemData.name] = new Item(itemData, Number.parseInt(id));
                    return acc;
                }, {} as { [key: string]: Item });

                // Add unique item stats/effects not captured by described stats alone.
                try {
                    itemMap["Immortal Path"].stats.set(StatType.DamageMagicAmpRatio, 0.04)
                    itemMap["Immortal Path"].stats.set(StatType.DamagePhysicalAmpRatio, 0.04);
                    itemMap["Immortal Path"].stats.set(StatType.DamageTrueAmpRatio, 0.04);

                    itemMap["Swiftmarch"].stats.set(StatType.AdaptiveForce, 20); // practical estimate

                    itemMap["Actualizer"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let damageAmp = 0.15 + 0.00005 * gameConfig.playerStatMods.get(StatType.Mana);

                                return gameConfig.transition({
                                    playerStatMods: NumberMap.sumPerKey(
                                        gameConfig.playerStatMods,
                                        new NumberMap<StatType>([
                                            [StatType.DamageMagicAmpRatio, damageAmp],
                                            [StatType.DamagePhysicalAmpRatio, damageAmp],
                                            [StatType.DamageTrueAmpRatio, damageAmp]
                                        ])
                                    )
                                });
                            })
                        ]
                    ];

                    itemMap["Blackfire Torch"].effectsPerRank = [
                        [
                            Effect.createDamageEffect(DamageType.Magic, 60, [[StatType.AbilityPower,0.06]]),
                            new Effect(
                                (gameConfig : GameConfig): GameConfig => {
                                    return gameConfig.transition({
                                        playerStatMods: new NumberMap<StatType>([
                                            [StatType.AbilityPowerAmpRatio, gameConfig.playerStatMods.get(StatType.AbilityPowerAmpRatio) + 0.04]
                                        ])
                                    });
                                }
                            )
                        ]
                    ];

                    itemMap["Dusk and Dawn"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 0, [[StatType.AttackDamageBase,0.75],[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Hextech Gunblade"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 175, [[StatType.ChampionLevelUps,(253-175)/17],[StatType.AbilityPower,0.3]])]
                    ];

                    itemMap["Hextech Rocketbelt"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 135, [[StatType.AbilityPower,0.15]])]
                    ];

                    itemMap["Horizon Focus"].effectsPerRank = [
                        [
                            new Effect(
                                (gameConfig : GameConfig): GameConfig => {
                                    return gameConfig.transition({
                                        damageAggregate: gameConfig.damageAggregate * 1.1
                                    });
                                }
                            )
                        ]
                    ];

                    itemMap["Liandry's Torment"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let rawDamage = new Damage(0, 0, gameConfig.targetStatsPostEval.get(StatType.Health) * 0.06);
                                let effectiveDamage = gameConfig.applyTargetDefense(rawDamage);

                                return gameConfig.transition({
                                    damageAggregate: gameConfig.damageAggregate + effectiveDamage.total
                                });
                            })
                        ]
                    ];

                    itemMap["Lich Bane"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 0, [[StatType.AbilityPower,0.45],[StatType.AttackDamageBase,0.75]])]
                    ];

                    itemMap["Luden's Echo"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 150, [[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Malignance"].effectsPerRank = [
                        [
                            new Effect(
                                (gameConfig: GameConfig): GameConfig => {
                                    return gameConfig.transition({
                                        targetStatMods: NumberMap.sumPerKey(
                                            gameConfig.targetStatMods,
                                            new NumberMap<StatType>([[StatType.MagicResistReductionDebuffFlat, 10]])
                                        )
                                    });
                                },
                                Effect.createDamageEffect(DamageType.Magic, 180, [[StatType.AbilityPower, 0.15]])
                            )
                        ]
                    ];

                    itemMap["Rabadon's Deathcap"].stats.set(StatType.AbilityPowerAmpRatio, 0.30);

                    itemMap["Redemption"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let rawDamage = new Damage(gameConfig.targetStatsPostEval.get(StatType.Health) * 0.1, 0, 0);
                                let effectiveDamage = gameConfig.applyTargetDefense(rawDamage);

                                return gameConfig.transition({
                                    damageAggregate: gameConfig.damageAggregate + effectiveDamage.total
                                });
                            })
                        ]
                    ];

                    itemMap["Shadowflame"].effectsPerRank = [
                        [
                            new Effect((gameConfig: GameConfig): GameConfig => {
                                let damageAmp = 0.2;

                                return gameConfig.transition({
                                    playerStatMods: NumberMap.sumPerKey(
                                        gameConfig.playerStatMods,
                                        new NumberMap<StatType>([
                                            [StatType.DamageMagicAmpRatio, damageAmp],
                                            [StatType.DamageTrueAmpRatio, damageAmp]
                                        ])
                                    )
                                });
                            })
                        ]
                    ];

                    itemMap["Stormsurge"].effectsPerRank = [
                        [Effect.createDamageEffect(DamageType.Magic, 125, [[StatType.AbilityPower,0.1]])]
                    ];

                    itemMap["Zhonya's Hourglass"].effectsPerRank = [];
                }
                catch (error) {
                    console.error('Error adding unique item stats/effects:', error);
                }

                return Object.entries(itemMap).map<Item>(([id, item]) => item);
            })();

            const runesData: ItemData[] = [
                {
                    name: "Jack of All Trades 05/10",
                    description: "",
                    colloq: "",
                    plaintext: "",
                    specialRecipe: null,
                    from: [],
                    into: [],
                    image: {
                        full: "https://wiki.leagueoflegends.com/en-us/images/Jack_of_All_Trades_rune.png",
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
                    maps: {  },
                    stats: {
                        "Ability Haste": 5,
                        "Adaptive Force": 8
                    },
                    depth: 1,
                },
                {
                    name: "Jack of All Trades 10/10",
                    description: "",
                    colloq: "",
                    plaintext: "",
                    specialRecipe: null,
                    from: [],
                    into: [],
                    image: {
                        full: "https://wiki.leagueoflegends.com/en-us/images/Jack_of_All_Trades_rune.png",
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
                    maps: {  },
                    stats: {
                        "Ability Haste": 10,
                        "Adaptive Force": 20
                    },
                    depth: 1,
                },
            ];

            items.push(Item.nothing, ...runesData.map<Item>(runeData => new Item(runeData)));

            return items.filter(item => 
                item == Item.nothing || item.stats.size > 0 || item.effectsPerRank.length > 0
            );
        }
        catch (error) {
            console.error('Error parsing items JSON:', error);
            return [];
        }
    })();
    Item.all.push(...catalogItems);
    Item.rebuildCatalogIndex();
}

export function initializeRuneCatalog(): void {
    const shardTree: RuneTree = (() => {
        const shardTree = new RuneTree<Shard>(-1, "Shards", "");

        const shardBranchA = new RuneBranch<Shard>(shardTree);
        shardBranchA.runes.push(
            new Shard(shardBranchA, [
                "Adaptive Force +9", 
                "dragontail-img/perk-images/StatMods/StatModsAdaptiveForceIcon.png", 
                [[StatType.AdaptiveForce, 9]], 
                []
            ]),
            new Shard(shardBranchA, [
                "Attack Speed +10%", 
                "dragontail-img/perk-images/StatMods/StatModsAttackSpeedIcon.png", 
                [], 
                []
            ]),
            new Shard(shardBranchA, [
                "Ability Haste +8", 
                "dragontail-img/perk-images/StatMods/StatModsCDRScalingIcon.png", 
                [[StatType.AbilityHaste, 8]], 
                []
            ])
        );

        const shardBranchB = new RuneBranch<Shard>(shardTree);
        shardBranchB.runes.push(
            new Shard(shardBranchB, [
                "Adaptive Force +9", 
                "dragontail-img/perk-images/StatMods/StatModsAdaptiveForceIcon.png", 
                [[StatType.AdaptiveForce, 9]], 
                []
            ]),
            new Shard(shardBranchB, [
                "Move Speed +2.5%", 
                "dragontail-img/perk-images/StatMods/StatModsMovementSpeedIcon.png", 
                [[StatType.MoveSpeedAmpRatio, 0.025]], 
                []
            ]),
            new Shard(shardBranchB, [
                "Health +10-200", 
                "dragontail-img/perk-images/StatMods/StatModsHealthPlusIcon.png", 
                [], 
                []
            ])
        );

        const shardBranchC = new RuneBranch<Shard>(shardTree);
        shardBranchC.runes.push(
            new Shard(shardBranchC, [
                "Health +65", 
                "dragontail-img/perk-images/StatMods/StatModsHealthScalingIcon.png", 
                [[StatType.Health, 65]], 
                []
            ]),
            new Shard(shardBranchC, [
                "Tenacity & Slow Resist +15%", 
                "dragontail-img/perk-images/StatMods/StatModsTenacityIcon.png", 
                [], 
                []
            ]),
            new Shard(shardBranchC, [
                "Health +10-200", 
                "dragontail-img/perk-images/StatMods/StatModsHealthPlusIcon.png", 
                [], 
                []
            ])
        );

        shardTree.branches.push(shardBranchA, shardBranchB, shardBranchC);

        return shardTree;
    })();

    const runestoneTrees: RuneTree[] = (() => {
        // Copy the array only; rune objects are constructed below and source JSON
        // entries are not mutated by that process.
        const runeTreeDatas = [...(runeTreesJSON as unknown as RuneTreeData[])];
        const runeTrees: RuneTree[] = runeTreeDatas
        .sort((treeDataA, treeDataB) => {
            const getTreeValue = (treeData: RuneTreeData): number => {
                switch (treeData.name) {
                    case "Precision":
                        return 9;
                    case "Domination":
                        return 8;
                    case "Sorcery":
                        return 7;
                    case "Resolve":
                        return 6;
                    case "Inspiration":
                        return 5;
                    case "Shards":
                        return 4;
                    default:
                        return 0;
                }
            };

            return getTreeValue(treeDataB) - getTreeValue(treeDataA);
        })
        .map((runeTreeData: RuneTreeData) => createRunestoneTree(runeTreeData));

        // Add unique rune stats/effects
        try {
            Rune.all.find(rune => rune.name == "Arcane Comet")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 2 * (15 + ((100 - 15) * levelUps / 17) + bonusDamageFromAd + bonusDamageFromAp);

                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = gameConfig.calculateEffectiveDamage(damage);

                        return gameConfig.transition({
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );

            Rune.all.find(rune => rune.name == "Electrocute")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 70 + (10 * levelUps) + bonusDamageFromAd + bonusDamageFromAp;

                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = gameConfig.calculateEffectiveDamage(damage);

                        return gameConfig.transition({
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );

            Rune.all.find(rune => rune.name == "Summon Aery")?.effectsPerRank.push(
                [
                    new Effect((gameConfig: GameConfig): GameConfig => {
                        const levelUps = gameConfig.playerStatsPostEval.get(StatType.ChampionLevelUps);
                        const bonusDamageFromAd = gameConfig.playerStatsPostEval.get(StatType.AttackDamageBonusFlat) * 0.1;
                        const bonusDamageFromAp = gameConfig.playerStatsPostEval.get(StatType.AbilityPower) * 0.05;
                        const damageType = bonusDamageFromAd > bonusDamageFromAp ? DamageType.Physical : DamageType.Magic;
                        const damageMagnitude = 10 + (40 * levelUps / 17) + bonusDamageFromAd + bonusDamageFromAp;

                        let damage: Damage;
                        switch (damageType) {
                            case DamageType.Magic:
                                damage = new Damage(0, 0, damageMagnitude);
                                break;
                            case DamageType.Physical:
                                damage = new Damage(0, damageMagnitude, 0);
                                break;
                            default:
                                damage = new Damage(damageMagnitude, 0, 0);
                                break;
                        }

                        damage = gameConfig.calculateEffectiveDamage(damage);

                        return gameConfig.transition({
                            damageAggregate: gameConfig.damageAggregate + damage.total
                        });
                    })
                ],
            );

            Rune.all.find(rune => rune.name == "Scorch")?.effectsPerRank.push(
                [
                    Effect.createDamageEffect(
                        DamageType.Magic, 
                        20,
                        [[StatType.ChampionLevelUps, (42.35 - 20) / 19]]
                    )
                ]
            );
        }
        catch (error) {
            console.error('Error adding unique rune stats/effects:', error);
        }

        return runeTrees;
    })();

    RuneTree.initializeCatalog(shardTree, runestoneTrees);
}

function createRunestoneTree(runeTreeData: RuneTreeData): RuneTree {
        const treeId = runeTreeData.id;
        const treeName = runeTreeData.name;
        const treeIcon = `dragontail-img/${runeTreeData.icon}`;
        const tree = new RuneTree<Runestone>(treeId, treeName, treeIcon);

        runeTreeData.slots.forEach((slot, i) => {
            let branch = i > 0 ? new RuneBranch<Runestone>(tree) : new RuneBranch<Keystone>(tree);
            slot.runes.forEach(runeData => 
                branch.runes.push(i > 0 ? new Runestone(branch, runeData) : new Keystone(branch, runeData))
            );
            tree.branches.push(branch);
        });

        return tree;
}

export function initializeChampionCatalog(): void {
    Object.assign(Champion.champs, {
        Ahri: new Champion(
            "Ahri", 
            "dragontail-img/champion/Ahri.png", 
            AdaptiveType.Magic,
            [
                [StatType.Armor, 21],
                [StatType.AttackDamageBase, 53],
                [StatType.Health, 590],
                [StatType.HealthRegenPer5sec, 2.5],
                [StatType.MoveSpeedBase, 330],
                [StatType.MagicResistance, 30],
                [StatType.Mana, 418],
                [StatType.ManaRegenPer5sec, 8],
            ], 
            [
                [StatType.Armor, 4.2],
                [StatType.AttackDamageBase, 3],
                [StatType.Health, 104],
                [StatType.HealthRegenPer5sec, 0.6],
                [StatType.MagicResistance, 1.3],
                [StatType.Mana, 25],
                [StatType.ManaRegenPer5sec, 0.8],
            ], 
            [
                new Ability("Orb of Deception", "dragontail-img/spell/AhriQ.png", [], [
                    [
                        Effect.createDamageEffect(DamageType.Magic, 35, [[StatType.AbilityPower, 0.5]], 
                            Effect.createDamageEffect(DamageType.True, 35, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 60, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 60, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 85, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 85, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 110, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 110, [[StatType.AbilityPower, 0.5]])
                        )
                    ],
                    [
                        Effect.createDamageEffect(DamageType.Magic, 135, [[StatType.AbilityPower, 0.5]],
                            Effect.createDamageEffect(DamageType.True, 135, [[StatType.AbilityPower, 0.5]])
                        )
                    ]
                ]),
                new Ability("Fox-Fire", "dragontail-img/spell/AhriW.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 64, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 96, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 128, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 160, [[StatType.AbilityPower, 0.72]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 192, [[StatType.AbilityPower, 0.72]]) ]
                ]),
                new Ability("Charm", "dragontail-img/spell/AhriE.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 80, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 120, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 160, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 200, [[StatType.AbilityPower, 0.85]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 240, [[StatType.AbilityPower, 0.85]]) ]
                ]),
                new Ability("Spirit Rush", "dragontail-img/spell/AhriR.png", [], [
                    [ Effect.createDamageEffect(DamageType.Magic, 75, [[StatType.AbilityPower, 0.35]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 125, [[StatType.AbilityPower, 0.35]]) ],
                    [ Effect.createDamageEffect(DamageType.Magic, 175, [[StatType.AbilityPower, 0.35]]) ]
                ]),
            ], 
        ),
        Sylas: new Champion(
            "Sylas", 
            "dragontail-img/champion/Sylas.png", 
            AdaptiveType.Magic,
            [
                [StatType.Armor, 29],
                [StatType.AttackDamageBase, 61],
                [StatType.Health, 600],
                [StatType.HealthRegenPer5sec, 9],
                [StatType.MagicResistance, 32],
                [StatType.MoveSpeedBase, 340],
                [StatType.Mana, 400],
                [StatType.ManaRegenPer5sec, 8],
            ], 
            [
                [StatType.Armor, 5.2],
                [StatType.AttackDamageBase, 3],
                [StatType.Health, 122],
                [StatType.HealthRegenPer5sec, 0.9],
                [StatType.Mana, 70],
                [StatType.MagicResistance, 2.55],
                [StatType.ManaRegenPer5sec, 0.8],
            ],
            [], 
        ),
    } as const);
}

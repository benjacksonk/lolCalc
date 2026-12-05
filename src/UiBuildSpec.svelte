<script lang="ts">
    import { Affector, BuildConfig, GameConfig, Item, Keystone, Quest, Rune, RuneBranch, Runestone, RuneTree, Shard, StatType } from "$lib/types.svelte";
    import UiAffectorPopTipButton from "./UiAffectorPopTipButton.svelte";
    import UiIcon from "./UiIcon.svelte";
    import UiNamedValueList from "./UiNamedValueList.svelte";
    import UiPopTipButton from "./UiPopTipButton.svelte";
    
    interface Props {
        buildConfigs: BuildConfig[];
        buildConfig: BuildConfig;
        buildIndex: number;
        derivedGameConfig: GameConfig;
    }

    let {
        buildConfigs = $bindable(),
        buildConfig = $bindable(),
        buildIndex,
        derivedGameConfig,
    }: Props = $props();

    let merchItems = $derived(Item.all
        .sort((a, b) => a.name.localeCompare(b.name))
        .sort((a, b) => a.specialRecipe == b.id || a.from.includes(b.id) || b.into.includes(a.id) ? 1 : b.specialRecipe == a.id || b.from.includes(a.id) || a.into.includes(b.id) ? -1 : 0)
        .sort((a, b) => a.depth - b.depth)
        .sort((a, b) => a.price - b.price)
        .sort((a, b) => a == Item.nothing ? -1 : b == Item.nothing ? 1 : 0)
    );

    let initialStats = $derived<[ArrayLike<[string, number]>, ArrayLike<[string, number]>]>([
        new Array<[string, number]>(),
        derivedGameConfig.playerStatsPostEval.entries().filter(
            ([statType, magnitude]: [StatType, number]) => 
            ![
                StatType.AttackDamageBase,
                StatType.AttackDamageBonusFlat,
                StatType.AttackDamageBonusFlatAmpRatio,
                StatType.AbilityPowerAmpRatio, 
                StatType.MoveSpeedBase,
                StatType.MoveSpeedBonusFlat,
                StatType.MoveSpeedAmpRatio,
            ].includes(statType)
        ).toArray()
    ]);

    let keystone = $derived(buildConfig.runeSet.equippedRunes.find(rune => rune instanceof Keystone));
</script>



<div class="UiBuildSpec">
    <div class="itemSlotGrid">
        {#each buildConfig.itemSlots as itemSlot, i}
        <UiAffectorPopTipButton affector={itemSlot.item} size={4} classes={"background-none border-none r-0"}>
            <div class="merchItems">
                {#each merchItems as merchItem, j (merchItem.name)}
                <UiAffectorPopTipButton affector={merchItem} size={4} classes={"background-none border-none r-0"} onmousedown={(e) => itemSlot.item = merchItem }/>
                {/each}
            </div>
        </UiAffectorPopTipButton>
        {/each}
    </div>
    
    {#snippet affectorIconList(affectors: ReadonlyArray<Affector>, size: 0|1|2|3|4|5|6|7|8|9)}
    {#if affectors.length > 0}
    <div class="affectorIconList h-stretch w-stretch display-column">
        {#each affectors as affector}
        <UiIcon {size} src={affector.icon} alt={affector.name} background={"transparent"}/>
        {/each}
    </div>
    {/if}
    {/snippet}

    <UiPopTipButton tooltipHeader={"Initial Stat Totals"}>
        {#snippet trigger({ props })}
        <button { ...props }
        style:--zoom={1} 
        style:padding={"0 8px"}
        class="background-none border-none r-0 display-column hw-stretch" 
        onclick={ (e) => buildConfigs.splice(buildIndex, 0, new BuildConfig(buildConfig)) }
        >
            <div class="affectorIconList h-stretch w-stretch display-column">
                {#if buildConfig.quest != Quest.nothing}
                <UiIcon size={1} src={buildConfig.quest.icon} alt={buildConfig.quest.name} background={"transparent"}/>
                {/if}

                {#if keystone}
                <UiIcon size={4} src={keystone.icon} alt={keystone.name} background={"transparent"}/>
                {/if}

                <span class="price display-row">
                    <span class="text-math">{buildConfig.totalCost.toFixed(0)}</span>
                    <span>g</span>
                </span>
            </div>
        </button>
        {/snippet}

        {#snippet tooltipContent()}
        <UiNamedValueList entries={initialStats}/>
        {/snippet}
    </UiPopTipButton>

    <UiPopTipButton tooltipHeader={"Runes"}>
        {#snippet trigger({ props })}
        <button { ...props }
        style:--zoom={1}
        class={"runeSpecButtonContents display-row background-none border-none r-0"}>
            {#if buildConfig.runeSet.equippedRunes.filter(rune => rune != Rune.nothing && !(rune instanceof Keystone)).length > 0}
                {@render affectorIconList(buildConfig.runeSet.primaries.slice(1).filter(rune => rune !== Rune.nothing), 1)}
                {@render affectorIconList(buildConfig.runeSet.secondaries.filter(rune => rune !== Rune.nothing), 1)}
                {@render affectorIconList(buildConfig.runeSet.shards.filter(rune => rune !== Rune.nothing), 1)}
            {:else}
                <UiIcon size={1} src={"dragontail-img/perk-images/Styles/RunesIcon.png"} alt={"No runes"} background={"transparent"}/>
            {/if}
        </button>
        {/snippet}
        
        {#snippet popoverContent()}
        <div class="runeTreesSpec display-row hw-max">
            {#snippet runeTreeSpec<T extends RuneTree|Quest>(
                equippedTopLevelOption: T,
                topLevelOptions: Array<T>,
                topLevelOptionHandler: (e: MouseEvent, item: T) => void,
                branches: Array<RuneBranch>,
                runeOptionHandler: (e: MouseEvent, item: Rune) => void,
            )}
            <div class="runeTreeSpec display-column w-max h-stretch">
                <div class="treeOrQuestSelector display-row w-stretch h-max">
                    {#each topLevelOptions as topLevelOption}
                    <UiPopTipButton tooltipHeader={topLevelOption.name}>
                        {#snippet trigger({ props })}
                        <button {...props}
                        class={`background-none border-none r-0 hw-stretch ${topLevelOption.name.toLowerCase()}`}
                        class:treeSlot={topLevelOption instanceof RuneTree}
                        class:questSlot={topLevelOption instanceof Quest}
                        class:equipped={equippedTopLevelOption == topLevelOption}
                        onmousedown={ (e) => topLevelOptionHandler(e, topLevelOption) }
                        >
                            <UiIcon size={2} src={topLevelOption.icon} alt={topLevelOption.name} background={"transparent"}/>
                        </button>
                        {/snippet}
                    </UiPopTipButton>
                    {/each}
                </div>

                <div class={`runeSelectors ${equippedTopLevelOption.name.toLowerCase()}`}>
                    {#each branches as branch, branchIndex}
                    <div class={`runeSelector display-row w-stretch h-max ${branch.tree.name.toLowerCase()}`} class:keystoneSelector={branch.runes.some(rune => rune instanceof Keystone)}>
                        {#each branch.runes as rune, runeIndex}
                        <UiPopTipButton tooltipHeader={rune.name}>
                            {#snippet trigger({ props })}
                            <button { ...props }
                            class={`runeSlot background-none border-none r-1d`}
                            class:keystoneSlot={rune instanceof Keystone}
                            class:shardSlot={rune instanceof Shard}
                            class:equipped={buildConfig.runeSet.equippedRunes.includes(rune)}
                            onmousedown={ (e) => runeOptionHandler(e, rune) }
                            >
                                <UiIcon 
                                size={rune instanceof Keystone ? 6 : 4} 
                                src={rune.icon} 
                                alt={rune.name} 
                                background={"transparent"}
                                classes={`r-1d`}
                                />
                            </button>
                            {/snippet}
                        </UiPopTipButton>
                        {/each}
                    </div>
                    {/each}
                </div>
            </div>
            {/snippet}

            {@render runeTreeSpec<RuneTree>(
                buildConfig.runeSet.primaryTree, 
                RuneTree.all.filter(tree => !tree.branches.some(branch => branch.runes.some(rune => rune instanceof Shard))), 
                (e, runeTree) => { buildConfig.runeSet.primaryTree = runeTree }, 
                buildConfig.runeSet.primaryTree.branches, 
                (e, rune) => { buildConfig.runeSet.togglePrimaryRune(rune) },
            )}
            {@render runeTreeSpec<RuneTree>(
                buildConfig.runeSet.secondaryTree, 
                RuneTree.all.filter(tree => !tree.branches.some(branch => branch.runes.some(rune => rune instanceof Shard))), 
                (e, runeTree) => { buildConfig.runeSet.secondaryTree = runeTree }, 
                buildConfig.runeSet.secondaryTree.branches.slice(1), 
                (e, rune) => { buildConfig.runeSet.toggleSecondaryRune(rune) },
            )}
            {@render runeTreeSpec<Quest>(
                buildConfig.quest, 
                Quest.all.filter(quest => quest != Quest.nothing), 
                (e, quest) => { buildConfig.quest = (buildConfig.quest == quest ? Quest.nothing : quest) }, 
                RuneTree.shardTree.branches, 
                (e, rune) => { buildConfig.runeSet.toggleShard(rune) },
            )}
        </div>
        {/snippet}

        {#snippet tooltipContent()}
        {#if buildConfig.runeSet.equippedRunes.length > 0}
        <div class="display-column">
        {#each buildConfig.runeSet.equippedRunes as rune}
            <span>{rune.name}</span>
        {/each}
        </div>
        {/if}
        {/snippet}
    </UiPopTipButton>
</div>



<style lang="scss">
    .UiBuildSpec {
        grid-column: span 3;
        display: grid;
        grid-template: max-content / subgrid;
        align-content: center;
    }
    
    .price {
        align-content: center;
        justify-content: center;
        text-align: right;
        // padding: 0 0.5em;
        gap: 0 0.125em;
        color: colors.hcl("honey", 5, 42);
        font-weight: 500;
    }

    .itemSlotGrid {
        padding: 1px 0 1px 2px;
        display: grid;
        grid-template: repeat(2, minmax(0,1fr)) / repeat(3, minmax(0,1fr));
        gap: 2px;
    }
    
    .merchItems {
        background: colors.gray(2);
        padding: 1px;
        display: grid;
        grid-auto-rows: max-content;
        grid-template-columns: repeat(11, max-content);
        gap: 2px;
    }

    .runeSpecButtonContents {
        justify-content: stretch;
        padding: 0 6px;
        gap: 0 8px;
    }

    .affectorIconList {
        justify-content: space-evenly;
        align-items: center;
        pointer-events: none;
    }

    .runeTreesSpec {
        overflow: visible;
		box-shadow:	shadows.$box-shadow-sup;
        background: colors.gray(2);
        border: 2px solid colors.gray(12);
        border-radius: 3px;
    }

    .runeTreeSpec {
        &:not(&:last-of-type) {
            border-right: 2px solid colors.gray(12);
        }
    }
    
    .treeSlot, .runeSelectors {
        background: radial-gradient(in oklab, 
            colors.gray(3) 40%,
            colors.gray(1),
        );
        border-color: colors.gray(6);

        &.precision {
            background: radial-gradient(in oklab, 
                colors.hcl(68, 5, 6) 40%,
                colors.hcl(88, 3, 2),
            );
            border-color: colors.hcl(68, 5, 6);
        }
        &.domination {
            background: radial-gradient(in oklab, 
                colors.hcl(28, 5, 6) 40%,
                colors.hcl(08, 3, 2),
            );
            border-color: colors.hcl(28, 5, 6);
        }
        &.sorcery {
            background: radial-gradient(in oklab, 
                colors.hcl(268, 5, 6) 40%,
                colors.hcl(248, 3, 2),
            );
            border-color: colors.hcl(268, 5, 6);
        }
        &.resolve {
            background: radial-gradient(in oklab, 
                colors.hcl(148, 5, 6) 40%,
                colors.hcl(168, 3, 2),
            );
            border-color: colors.hcl(148, 5, 6);
        }
        &.inspiration {
            background: radial-gradient(in oklab, 
                colors.hcl(208, 5, 6) 40%,
                colors.hcl(188, 3, 2),
            );
            border-color: colors.hcl(208, 5, 6);
        }
    }
    
    .questSlot {
        background: radial-gradient(in oklab, 
            colors.hcl(98, 5, 4) 40%,
            colors.hcl(78, 3, 2),
        );
        border-color: colors.hcl(98, 5, 6);
    }

    .runeSelectors {
        display: flex;
        flex-flow: column nowrap;
        justify-content: center;
        height: stretch;
        width: stretch;
        padding: 6px 0px 12px;
        gap: 8px;
    }

    .treeOrQuestSelector, .runeSelector {
        justify-content: center;
    }

    .runeSlot, .treeSlot, .questSlot {
        transition: ease-out 0.09s;

        &.keystoneSlot {
            filter: drop-shadow(0 0 3px #0004);
        }

        &:not(.equipped):not(&:hover) {
            filter: opacity(84%);
        }

        &.equipped:hover {
            filter: brightness(109%);
        }
    }

    .treeSlot, .questSlot {
        padding: 8px;
        border-width: 2px;
        border-style: solid;

        &:not(&.equipped) {
            background: colors.gray(1);
            border-color: transparent;
        }
    }

    .runeSelector {
        width: stretch;
        // justify-content: space-evenly;
        background: transparent;

        .runeSlot {
            width: max-content;
            height: max-content;
            border: 3px solid #0002;
            margin: 0 4px;

            &.equipped {
                border-color: #dca;
            }

            &.keystoneSlot, &.shardSlot {
                &:not(&.equipped) {
                    border-color: transparent;
                }
            }
        }

        &.keystoneSelector .runeSlot {
            margin: 0 -4px;
        }
    }
</style>
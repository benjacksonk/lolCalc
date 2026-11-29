<script lang="ts">
    import { Ability, BuildConfig, DefiniteNumberMap, StatType, type GameDiff, Champion, DiffAtlas, Affector, DiffMap } from "$lib/types.svelte";
    import { SvelteSet } from "svelte/reactivity";
    import UiAffectorSequence from "../UiAffectorSequence.svelte";
    import UiBuildSpec from "../UiBuildSpec.svelte";
    import UiChampSpec from "../UiChampSpec.svelte";
    import UiTargetSpec from "../UiTargetSpec.svelte";
    import UiIcon from "../UiIcon.svelte";

    let champ: Champion 
    = $state(Champion.all[0]);

    let abilityRanks: DefiniteNumberMap<Ability>
    = $state(new DefiniteNumberMap());

    let targetBaseStats: DefiniteNumberMap<StatType>
    = $state(new DefiniteNumberMap());

    let buildConfigs: BuildConfig[] 
    = $state([new BuildConfig()]);

    let diffAtlas: DiffAtlas 
    = $derived(new DiffAtlas(champ, abilityRanks, targetBaseStats, buildConfigs));

    let absoluteDiffsToShow 
    = $state(new SvelteSet<GameDiff>());
    
    let inPercentages: boolean 
    = $state(false);

    function deleteBuild(lastBuild: BuildConfig) {
        buildConfigs.splice(buildConfigs.indexOf(lastBuild), 1);
    }

    function setAbsoluteDiffs(focalDiffMap: DiffMap, focalDiff: GameDiff) {
        let focalBuild 
        = focalDiff.builtInitialGameConfig.origin.build;

        let diffsSharingBuild
        = [diffAtlas.get(null), ...diffAtlas.values()]
        .flatMap((diffMap: DiffMap) => diffMap.entries().toArray())
        .filter(([build, diff]: [BuildConfig, GameDiff]) => build == focalBuild)
        .map(([build, diff]: [BuildConfig, GameDiff]) => diff);

        absoluteDiffsToShow = new SvelteSet([focalDiff, ...focalDiffMap.values(), ...diffsSharingBuild]);
    }
    
    function clearAbsoluteDiffs() {
        absoluteDiffsToShow.clear();
    }
</script>



<main>
    <div class="bg">
        <div class="bg-noisy-luminosity"></div>
    </div>

    <div class="content display-column">
        <div class="champSpecs">
            <UiChampSpec bind:champ bind:abilityRanks/>
            <span>vs</span>
            <UiTargetSpec bind:targetBaseStats/>
        </div>

        <div class="diffTable h-stretch"
        style:grid-template-rows={`repeat(${1 + buildConfigs.length}, max-content)`}
        style:grid-template-columns={`repeat(${4 + champ.abilities.length + 1}, max-content) auto`}
        >
            <div class="toggle damageSwitchControl">
                <span class="damageSwitchText" class:active={!inPercentages}>Damage</span>
                <input type="checkbox" bind:checked={inPercentages}/>
                <label></label>
                <span class="damageSwitchText" class:active={inPercentages}>Health</span>
            </div>

            <div class="abilities">
                {#each champ.abilities as ability, i (ability.name)}
                <UiIcon size={4} src={ability.icon} alt={ability.name} classes="r-min lightSheerBorder"/>
                {/each}
            </div>

            <div class="builds">
                {#each buildConfigs as buildConfig, i}
                <div class="buildRow">
                    <button class="button_deleteBuild"
                    onmousedown={(e) => { e.preventDefault(); deleteBuild(buildConfig); }}
                    disabled={buildConfigs.length <= 1}
                    >𐌢</button>
                    
                    <div class="buildConfigAndDiffs" style:grid-column={`span ${3 + champ.abilities.length + 1}`}>
                        <UiBuildSpec 
                        bind:buildConfigs={buildConfigs}
                        bind:buildConfig={buildConfigs[i]} 
                        buildIndex={i}
                        derivedGameConfig={diffAtlas.get(null).get(buildConfig).builtInitialGameConfig}
                        />
                        
                        <div class="buildDiffs" style:grid-column={`span ${champ.abilities.length + 1}`}>
                            {#snippet damageDiff(diffMap: DiffMap, diff: GameDiff, showUnits: boolean)}
                            <button class="effectOutcome r-0"
                            class:absolute={absoluteDiffsToShow.has(diff)}
                            onmouseenter={(e) => { e.preventDefault(); setAbsoluteDiffs(diffMap, diff); }}
                            onmouseleave={(e) => { e.preventDefault(); clearAbsoluteDiffs(); }}
                            >
                                <div class="diffDamage">
                                    <span class="diffPart">
                                        <span class="operator" class:negative={diff.damageDiff < 0}>{diff.damageDiff < 0 ? '－' : '＋'}</span>
                                        <span class="amount text-math">{(100 * diff.damageDiff_ratio).toFixed(0)}</span>
                                        <span class="context">%</span>
                                    </span>

                                    <span class="diffPart">
                                        <span class="operator" class:negative={diff.damageDiff < 0}>{diff.damageDiff < 0 ? '－' : '＋'}</span>
                                        <span class="amount text-math">{(inPercentages ? diff.damageDiff * 100 / diff.builtInitialGameConfig.targetStatsPostEval.get(StatType.Health) : diff.damageDiff).toFixed(0)}</span>
                                        {#if inPercentages}
                                        <span class="context">%</span>
                                        {/if}
                                    </span>
                                    
                                    <span class="diffPart">
                                        <span class="operator">＝</span>
                                        <span class="amount text-math">{(inPercentages ? diff.builtEndGameConfig.damageAggregate * 100 / diff.builtInitialGameConfig.targetStatsPostEval.get(StatType.Health) : diff.builtEndGameConfig.damageAggregate).toFixed(0)}</span>
                                        {#if inPercentages}
                                        <span class="context">%</span>
                                        {/if}
                                    </span>
                                    
                                    {#if showUnits}
                                    <span class="unit">Damage</span>
                                    {/if}
                                </div>

                                <div class="diffBonusDamagePerGold">
                                    <span class="diffPart">
                                        <span class="operator" class:negative={diff.builtEndGameConfig.damageAggregate - diffMap.min_damage < 0}>{diff.builtEndGameConfig.damageAggregate - diffMap.min_damage < 0 ? "－" : "＋"}</span>
                                        <span class="amount text-math" class:negative={(diff.builtEndGameConfig.damageAggregate - diffMap.min_damage) / diffMap.min_damage < 0}>{Math.abs(100 * ((diff.builtEndGameConfig.damageAggregate - diffMap.min_damage) / diffMap.min_damage)).toFixed(0)}</span>
                                        <span class="context">{showUnits ? "%     Damage" : "%"}</span>
                                    </span>

                                    <span class="diffPart">
                                        <span class="operator" class:negative={diff.damageDiff_perGold - diffMap.min_damageDiff_perGold < 0}>{diff.damageDiff_perGold - diffMap.min_damageDiff_perGold < 0 ? "－" : "＋"}</span>
                                        <span class="amount text-math" class:negative={(diff.damageDiff_perGold - diffMap.min_damageDiff_perGold) / diffMap.min_damageDiff_perGold < 0}>{Math.abs(100 * ((diff.damageDiff_perGold - diffMap.min_damageDiff_perGold) / diffMap.min_damageDiff_perGold)).toFixed(0)}</span>
                                        <span class="context">{showUnits ? "%     Δ / Gold" : "%"}</span>
                                    </span>

                                    {#if showUnits}
                                    <span class="unit"></span>
                                    {/if}
                                </div>
                            </button>
                            {/snippet}
                            
                            {#each champ.abilities as ability}
                            {@render damageDiff(diffAtlas.get(ability), diffAtlas.get(ability).get(buildConfig), false)}
                            {/each}
                            
                            {@render damageDiff(diffAtlas.get(null), diffAtlas.get(null).get(buildConfig), true)}
                        </div>
                    </div>
                    
                    <UiAffectorSequence bind:affectorQueue={buildConfig.affectorQueue}
                    affectorOptions={[
                        ...champ.abilities, 
                        ...Affector.allBasicAffectors, 
                        ...buildConfig.runeSet.primaries, 
                        ...buildConfig.runeSet.secondaries,
                        ...buildConfig.items
                    ].filter(affector => affector.effectsPerRank.length > 0)}
                    />
                </div>
                {/each}
            </div>
        </div>
    </div>
</main>



<style lang="scss">
    main {
        white-space: pre-wrap;
        width: 100%;
        height: 100dvh;
        color: #ccc;
        overflow: hidden hidden;
        display: grid;
        grid-template: 100% / 100%;
    }

    .bg, .bg::before, .bg::after, .bg *, .bg *::before, .bg *::after, .content {
        grid-row: 1 / -1; grid-column: 1 / -1;
    }
	.bg {
        --champSplash: url(https://wiki.leagueoflegends.com/en-us/images/Ahri_OriginalCentered.jpg);
        
        --noise: url("data:image/svg+xml,%3Csvg viewBox='0 0 500 500' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E");
        --paint: var(--champSplash);
        --paintBlur: 5.5px;
        --paintFilter: 
        contrast(40%)
        brightness(85%)
        blur(var(--paintBlur));

        z-index: -1;
        background: black;
        background-position: center;
        background-size: cover;
        
        &, &::before, &::after, *, *::before, *::after {
            border-radius: inherit;
            position: absolute;
            inset: 0;
        }
        
        .bg-noisy-luminosity {
            z-index: -1;
            mix-blend-mode: luminosity;
            background: 
				var(--noise) 0 0 / 500px 500px repeat fixed, // semitransparent noise
				linear-gradient(in oklab to bottom, #464646) 0 0 / cover fixed // base underlies noise to create 128 grey average
            ;

            &::before, 
            &::after 
            {
                content: '';
                background: var(--paint);
                background-position: center;
                background-size: cover;
                filter: var(--paintFilter);
            }
            &::before {
                mix-blend-mode: hard-light;
            }
            &::after {
                opacity: 85%; // denoise as desired
            }
        }

        &::before, 
        &::after {
            content: '';
        }
        &::before {
            mix-blend-mode: color;
            background: var(--paint);
            background-position: center;
            background-size: cover;
            filter: var(--paintFilter);
            //opacity: 50%; // saturate as desired
        }
        &::after {
            background: radial-gradient(in oklab, transparent, colors.hcl("blue", 4, 1));
            box-shadow: inset 0 0 calc(2 * var(--paintBlur)) var(--paintBlur) colors.gray(1);
        }
    }
    
    .content {
        overflow: hidden hidden;
    }

    .champSpecs {
        padding: 10px;
        border-bottom: 1px solid #fff1;
        display: grid;
        background: radial-gradient(at top in oklab, colors.hcl("blue", 1, 11), transparent);

        grid-auto-flow: column;
        grid-template-columns: minmax(max-content, 1fr) max-content minmax(min-content, 1fr);
        justify-content: center;
        align-items: center;
        gap: 18px;
    }

    .damageSwitchControl {
        grid-column: 2 / span 3;
        align-self: center;
        justify-self: start;
        color: #fff;

        .damageSwitchText {

            :first-of-type {
                text-align: end;
            }

            :last-of-type {
                text-align: start;
            }

            &:not(.active) {
                color: #fff8;
            }
        }
    }

    .toggle {
        $-toggle-knob-height: 18px; //18px
        $-toggle-knob-aspect-ratio: 1.4; //1.4
        $-toggle-bar-height: 12px; //12px
        $-toggle-bar-width: 48px; //48px
        $-toggle-is-horizontal: $-toggle-bar-width > $-toggle-bar-height;
        position: relative;
        height: max-content;
        display: flex;
        flex-flow: if($-toggle-is-horizontal, row, column) nowrap;
        gap: 0.6em;
        align-items: center;
        box-sizing: border-box;

        label {
            $-toggle-border-shadow-color: #0005;
            $-toggle-border-color: #d59d95; // H=28 C=phi^4 Lr=100cbrt(0.5)
            $-toggle-bg-color: #eb9286; // H=28 C=phi^5 Lr=100sqrt(0.5)
            $-toggle-box-shadow: if($-toggle-is-horizontal,
                (
                    inset 0 0 0 2px $-toggle-border-color,
                    inset 0.5px 1px 2px 1.76px $-toggle-border-shadow-color
                ),
                (
                    inset 0 0 0 2px $-toggle-border-color,
                    inset 1px 0.5px 2px 1.76px $-toggle-border-shadow-color
                )
            );
            
            content: '';
            position: relative;
            display: flex;
            height: $-toggle-bar-height;
            width: $-toggle-bar-width;
            flex-flow: if($-toggle-is-horizontal, column, row) nowrap;
            align-content: center;
            justify-content: center;
            // align-items: center;
            // justify-items: center;
            background: $-toggle-bg-color;
            box-shadow: $-toggle-box-shadow;
        }
        label,
        label:after {
            box-sizing: border-box;
            border-radius: 9999px;
            transition: 0.125s ease-out;
        }
        label:after {
            @include fonts.text-passage(13pt);
            text-align: center;
            padding-top: 0.25cap;
            
            content: '#';
            display: grid;
            height: $-toggle-knob-height;
            aspect-ratio: $-toggle-knob-aspect-ratio;
            grid-template: max-content / max-content;
            color: colors.gray(5);
            align-content: center;
            justify-content: center;
            align-items: center;
            justify-items: center;
            position: absolute;
            background: #fff;
        }
        
        input[type="checkbox"] {
            position: absolute;
            inset: 0;
            z-index: 10;
            cursor: pointer;
            opacity: 0;
            
            &:checked + label {
                $-toggle-border-shadow-color: #0005;
                $-toggle-border-color: #90ba95; // H=148 C=phi^4 Lr=100cbrt(0.5)
                $-toggle-bg-color: #7bc185; // H=148 C=phi^5 Lr=100sqrt(0.5)
                $-toggle-box-shadow: if($-toggle-is-horizontal, 
                    (
                        inset 0 0 0 2px $-toggle-border-color,
                        inset 0.5px 1px 2px 1.76px $-toggle-border-shadow-color, 
                        inset $-toggle-bar-width 0 $-toggle-bg-color
                    ),
                    (
                        inset 0 0 0 2px $-toggle-border-color,
                        inset 1px 0.5px 2px 1.76px $-toggle-border-shadow-color, 
                        inset 0 $-toggle-bar-height $-toggle-bg-color
                    )
                );
                box-shadow: $-toggle-box-shadow;
            }
            &:checked + label:after {
                $-toggle-knob-transform: if($-toggle-is-horizontal,
                    translatex($-toggle-bar-width - ($-toggle-knob-height * $-toggle-knob-aspect-ratio)),
                    translatey($-toggle-bar-height - $-toggle-knob-height)
                );
                content: '%';
                transform: $-toggle-knob-transform;
            }
        }
    }
    
    .diffTable {
        overflow: hidden auto;
        padding: 10px 10px;
        background: linear-gradient(in oklab to top, colors.hcl("blue", 4, 1), transparent);
        display: grid;
        
        gap: 8px 0;
        grid-auto-rows: max-content;
        // grid-auto-columns: max-content;
        // justify-content: stretch;
    }

    .abilities {
        grid-column: 5 / -1;
        display: grid;

        grid-auto-flow: column;
        grid-template: subgrid / subgrid;
        justify-items: center;
    }

    .builds {
        --diffRadius: 11px;
        width: 100%;
        grid-row: 2 / -1;
        grid-column: 1 / -1;
        display: grid;
        
        grid-template: subgrid / subgrid;
    }

    .buildRow {
        grid-column: 1 / -1;
        display: grid;
        grid-auto-flow: column;
        grid-template: subgrid / subgrid;
        align-content: center;
    }

    .buildConfigAndDiffs {
        margin-right: 5px;
        background: linear-gradient(in oklab to bottom,
            colors.hcl("blue", 0, 3),
            colors.$lol-darkness,
        );
        border-style: solid;
        border-width: 1px 0;
        border-color: colors.hcl("blue", 0, 4);
        border-bottom-color: colors.hcl("blue", 0, 3);
        border-radius: 0 var(--diffRadius) var(--diffRadius) 0;
        box-shadow: shadows.$box-shadow-min;
        display: grid;
        grid-template: subgrid / subgrid;
    }

    .buildDiffs {
        margin: -1px 0;
        background: linear-gradient(in oklab to bottom, 
            colors.hcl("blue", 2, 8), 
            colors.hcl("blue", 2, 11), 
            colors.hcl("blue", 2, 7)
        );
        overflow: hidden;
        border-style: solid;
        border-width: 2px;
        border-radius: var(--diffRadius);
        border-color: colors.hcl("blue", 2, 9);
        display: grid;
        gap: 0 1px;
        grid-template: subgrid / subgrid;
    }

    .button_deleteBuild {
        display: grid;
        padding: 0 5px;
        color: colors.hcl("red", 5, 28);
        background: colors.hcl("red", 5, 12);
        border-width: 2px 0 2px 2px;
        border-style: solid;
        border-color: colors.hcl("red", 5, 13) colors.hcl("red", 5, 15);
        border-radius: 50% 0 0 50%;
        align-content: center;
        text-align: center;

        &[disabled] {
            background: colors.gray(2);
            border-color: colors.gray(4);
            color: colors.gray(5);
        }

        &:not([disabled]):hover {
            background: colors.hcl("red", 5, 15);
            border-color: colors.hcl("red", 5, 16) colors.hcl("red", 5, 18);
            color: colors.hcl("red", 5, 32);
        }
    }
    
    &:not(:hover) .diffDamage,
    &:hover .diffBonusDamagePerGold {
        // visibility: hidden;
    }

    .effectOutcome {
        cursor: default;
        height: 100%;
        width: 100%;
        display: grid;
        padding: 0 1em;
        border: none;
        color: colors.hcl("aqua", 1, 45);
        background: linear-gradient(in oklab to bottom,
            colors.hcl("blue", 2, 8),
            colors.hcl("blue", 2, 7),
        );
        grid-template-columns: subgrid;
        grid-auto-rows: 1fr;
        align-content: center;

        &.absolute {
            color: colors.hcl("aqua", 5, 49);
            background: linear-gradient(in oklab to bottom,
                colors.hcl("blue", 2, 12),
                colors.hcl("blue", 2, 10),
            );
            grid-template-rows: repeat(3, minmax(0,1fr));
        }

        &:not(.absolute) .diffDamage,
        &.absolute .diffBonusDamagePerGold {
            visibility: hidden;
        }

        &:hover::after {
            box-shadow: none;
        }
    }

    .diffDamage,
    .diffBonusDamagePerGold {
        grid-row: 1 / -1;
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: max-content 1fr max-content max-content;
        align-content: center;
    }

    .diffPart {
        grid-column: span 3;
        display: grid;
        grid-template: subgrid / subgrid;
        align-items: baseline;
    }
    
    .operator {
    }
    
    .amount {
    }
    
    .context {
        margin-left: 0.125em;
        text-align: left;
    }

    .operator,
    .context {
        color: colors.hcl("aqua", 0, 28);
    }
    .unit {
        color: colors.hcl("aqua", 0, 34);
    }
    
    .unit {
        display: grid;
        grid-column: -1;
        margin-left: 0.5em;
        align-content: center;
        grid-template-columns: subgrid;
    }

    .diffDamage > .unit {
        grid-row: 1 / span 3;
    }

    .diffBonusDamagePerGold > .unit {
        grid-row: 1 / span 2;
    }

    .sequencesPerBuild {
        display: grid;
        grid-template: subgrid / subgrid;
    }

    .negative {
        color: #f88;
    }
</style>
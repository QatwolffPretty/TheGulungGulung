
'use strict';

/* THE GULUNG GULUNG
   BATCH COSTING SYSTEM V1
*/

drawCosts = function drawBatchCosts() {

    const v = $('#view');

    v.innerHTML = `
        <span class="eyebrow">BUSINESS MANAGEMENT</span>
        <h2>Batch costing & pricing.</h2>

        <p class="intro">
            Record supermarket pack prices and calculate
            costs based on actual production yield.
            No weighing ingredients for every roll.
        </p>

        <div class="split">

            <form id="ingredientform" class="panel">

                <h3>01 / Purchase pack</h3>

                ${select(
                    'id',
                    'Existing ingredient',
                    [
                        ['', 'New ingredient'],
                        ...ingredients.map(i => [i.id, i.name])
                    ]
                )}

                ${field(
                    'name',
                    'Ingredient name & pack size',
                    '',
                    'text',
                    'required maxlength="150" placeholder="Carrot 500g"'
                )}

                ${field(
                    'pack_cost',
                    'Price of ONE pack (RM)',
                    '',
                    'number',
                    'required min="0" max="999999" step="0.01"'
                )}

                <p class="small">
                    Example: Carrot 500g costs RM2.99.
                    Create a separate ingredient if the
                    pack size changes.
                </p>

                <button>Save purchase pack</button>

            </form>

            <div class="panel">

                <h3>Saved ingredients</h3>

                ${ingredients.length
                    ? table(
                        ['Ingredient', 'Price / pack'],
                        ingredients.map(i => [
                            esc(i.name),
                            rm(i.pack_cost)
                        ])
                    )
                    : '<p>No purchase packs recorded yet.</p>'
                }

            </div>

        </div>

        <form id="recipeform" class="panel">

            <h3>02 / Production batch</h3>

            ${select(
                'product_id',
                'Select product',
                products.map(p => [
                    p.id,
                    p.category + ' ' + p.name
                ])
            )}

            <div id="recipefields"></div>

        </form>

        <h3>03 / Saved product margins</h3>

        ${table(
            [
                'Product',
                'Direct cost',
                'Selling price',
                'Gross margin',
                'Suggested price'
            ],

            products.map(p => {

                const c = calc(p.id);
                const s = suggested(p.id);

                return [
                    esc(p.category + ' ' + p.name),
                    c === null ? 'Set batch recipe' : rm(c),
                    rm(p.price),

                    c === null || !Number(p.price)
                        ? '—'
                        : ((p.price - c) / p.price * 100)
                            .toFixed(1) + '%',

                    s === null ? '—' : rm(s)
                ];
            })
        )}

        <p class="small">
            Purchase pack prices are costing references,
            not inventory or purchase history records.
            Existing order cost snapshots are preserved.
        </p>
    `;


    // SAVE PURCHASE PACK

    const f = $('#ingredientform');

    f.elements.id.onchange = () => {

        const i = ingredients.find(
            x => String(x.id) === f.elements.id.value
        );

        f.elements.name.value = i?.name ?? '';
        f.elements.pack_cost.value = i?.pack_cost ?? '';
    };


    f.onsubmit = guarded(async e => {

        const d = data(e.currentTarget);

        const id = d.id;
        const name = d.name.trim();
        const price = Number(d.pack_cost);

        if (!name || !Number.isFinite(price) || price < 0) {
            throw Error('Enter a valid ingredient and price.');
        }

        const payload = {
            name: name,
            pack_cost: price
        };

        // Internal pack representation.
        // Existing ingredient units remain unchanged.

        if (!id) {
            payload.usable_qty = 1000;
            payload.unit = 'pack-share';
        }

        await write(
            id ? 'ingredients?id=eq.' + id : 'ingredients',
            id ? 'PATCH' : 'POST',
            payload
        );

        await adminLoad();

        msg('Purchase pack saved successfully.');

    });


    // BATCH COST CALCULATION

    const rf = $('#recipeform');

    const round = (n, digits = 2) =>
        Math.round(
            (n + Number.EPSILON) * 10 ** digits
        ) / 10 ** digits;


    function renderBatch() {

        const id = Number(rf.elements.product_id.value);

        const product = products.find(
            p => Number(p.id) === id
        );

        if (!product) {
            $('#recipefields').textContent =
                'No products available.';
            return;
        }

        const config = pc(id);
        const rolls = Number(product.rolls);

        const savedRows = recipes.filter(
            r => Number(r.product_id) === id
        );

        const initial = savedRows.length ? 10 : '';

        const outputLabel =
            rolls === 1
                ? 'Total finished sellable rolls'
                : rolls > 1
                    ? 'Total finished sets (' + rolls + ' rolls per set)'
                    : 'Total finished sauce portions';


        $('#recipefields').innerHTML = `

            <div class="notice">
                Enter how many packs you used for this batch.
                1 = Full pack,
                0.5 = Half pack,
                0.25 = Quarter pack,
                2 = Two packs.
            </div>

            ${field(
                'batch_yield',
                outputLabel,
                initial,
                'number',
                'required min="1" max="10000" step="1"'
            )}

            <h3>Ingredients used</h3>

            ${ingredients.map(i => {

                const saved = savedRows.find(
                    r => String(r.ingredient_id) === String(i.id)
                );

                const packs = saved
                    ? Number((
                        Number(saved.qty) * 10 /
                        Number(i.usable_qty)
                    ).toFixed(8))
                    : 0;

                return field(
                    'i_' + i.id,
                    i.name + ' · ' + rm(i.pack_cost) + '/pack',
                    packs,
                    'number',
                    'required min="0" max="10000" step="any"'
                );

            }).join('')}

            ${field(
                'extra_batch',
                'Other direct costs for whole batch (RM)',
                round(Number(config.extra_cost) * (initial || 0)),
                'number',
                'required min="0" max="999999" step="0.01"'
            )}

            ${field(
                'overhead_batch',
                'Allocated overhead for whole batch (RM)',
                round(Number(config.overhead) * (initial || 0)),
                'number',
                'required min="0" max="999999" step="0.01"'
            )}

            ${field(
                'target_margin',
                'Target profit margin (%)',
                config.target_margin,
                'number',
                'required min="0" max="99.99" step="0.01"'
            )}

            <div id="batchresult" aria-live="polite"></div>

            <label class="check">
                <input type="checkbox" required>
                All ingredients, filling, sauces and relevant
                production costs have been included.
            </label>

            <button>Save batch recipe</button>

            <button
                type="button"
                id="applyprice"
                class="outline">
                Apply saved suggested price
            </button>

            <p class="small">
                Saved recipes are displayed again as
                quantities for 10 saleable units.
                Historical batch records are not stored.
                Avoid counting the same cost twice.
            </p>
        `;


        function calculate() {

            const d = data(rf);

            const output = Number(d.batch_yield);
            const extra = Number(d.extra_batch);
            const overhead = Number(d.overhead_batch);
            const margin = Number(d.target_margin);

            if (
                !Number.isInteger(output) ||
                output < 1 ||
                output > 10000 ||
                !Number.isFinite(extra) ||
                extra < 0 ||
                !Number.isFinite(overhead) ||
                overhead < 0 ||
                !Number.isFinite(margin) ||
                margin < 0 ||
                margin >= 100
            ) {
                throw Error('Enter valid batch quantities, costs and margin.');
            }

            const usage = ingredients.map(i => ({
                ingredient: i,
                packs: Number(d['i_' + i.id])
            }));

            if (usage.some(
                x => !Number.isFinite(x.packs) || x.packs < 0
            )) {
                throw Error('Invalid pack quantity.');
            }

            const used = usage.filter(x => x.packs > 0);

            if (!used.length) {
                throw Error('Enter the ingredients used.');
            }

            const ingredientCost = used.reduce(
                (sum, x) =>
                    sum + x.packs *
                    Number(x.ingredient.pack_cost),
                0
            );

            const batchCost =
                ingredientCost + extra + overhead;


            // Convert batch usage to the existing
            // Supabase recipe format.

            const rows = used.map(x => ({

                ingredient_id: x.ingredient.id,

                qty: round(
                    x.packs *
                    Number(x.ingredient.usable_qty) /
                    output,
                    3
                )
            }));

            if (rows.some(
                r => r.qty <= 0 || r.qty >= 1000000000
            )) {
                throw Error('Recipe quantity exceeds storage precision.');
            }

            const extraUnit = round(extra / output);
            const overheadUnit = round(overhead / output);

            const direct = round(
                rows.reduce((sum, r, index) => {

                    const i = used[index].ingredient;

                    return sum +
                        r.qty *
                        Number(i.pack_cost) /
                        Number(i.usable_qty);

                }, 0) + extraUnit
            );

            const unitCost = direct + overheadUnit;

            const suggestedPrice = Math.ceil(
                unitCost / (1 - margin / 100) * 20 - 1e-9
            ) / 20;

            const sellingPrice = Number(product.price);

            const unitProfit = sellingPrice - unitCost;

            const actualMargin = sellingPrice > 0
                ? unitProfit / sellingPrice * 100
                : null;

            return {
                id,
                output,
                ingredientCost,
                batchCost,
                direct,
                unitCost,
                unitProfit,
                actualMargin,
                sellingPrice,
                suggestedPrice,
                extraUnit,
                overheadUnit,
                margin,
                rows
            };
        }


        function preview() {

            try {

                const r = calculate();

                const metrics = [
                    ['Ingredient cost', rm(r.ingredientCost)],
                    ['Full batch cost', rm(r.batchCost)],
                    ['Finished saleable units', r.output],
                    ['Estimated cost / item', rm(r.unitCost)],
                    ['Current selling price', rm(r.sellingPrice)],
                    ['Estimated profit / item', rm(r.unitProfit)],

                    ['Full-cost margin',
                        r.actualMargin === null
                            ? '—'
                            : r.actualMargin.toFixed(1) + '%'
                    ]
                ];

                if (rolls > 1) {
                    metrics.push([
                        'Average cost per roll',
                        rm(r.unitCost / rolls)
                    ]);
                }

                metrics.push([
                    'Potential batch profit',
                    rm(r.output * r.sellingPrice - r.batchCost)
                ]);

                $('#batchresult').innerHTML = `

                    <div class="metrics">

                        ${metrics.map(([label, value]) => `

                            <div class="metric">
                                <small>${esc(label)}</small>
                                <strong>${esc(value)}</strong>
                            </div>

                        `).join('')}

                    </div>

                    <div class="notice">
                        <small>RECOMMENDED SELLING PRICE</small>
                        <div class="total">
                            ${rm(r.suggestedPrice)}
                        </div>
                        <p>Target margin: ${r.margin}%</p>
                        <p class="small">
                            Per saleable item or set.
                            Cost estimates are rounded.
                        </p>
                    </div>
                `;

            } catch (error) {

                $('#batchresult').textContent =
                    error.message;
            }
        }


        rf.oninput = preview;


        // SAVE RECIPE TO SUPABASE

        rf.onsubmit = guarded(async e => {

            const r = calculate();

            await rpc('save_recipe', {

                p_product: r.id,
                p_extra: r.extraUnit,
                p_overhead: r.overheadUnit,
                p_margin: r.margin,
                p_rows: r.rows

            });

            await adminLoad();

            msg('Batch recipe saved successfully.');
        });


        // APPLY PRICE ONLY WITH OWNER APPROVAL

        $('#applyprice').onclick = guarded(async () => {

            const price = suggested(id);

            if (price === null) {
                throw Error('Save batch recipe first.');
            }

            if (!confirm(
                'Apply saved selling price ' +
                rm(price) +
                ' to storefront?'
            )) return;

            await write(
                'products?id=eq.' + id,
                'PATCH',
                { price: price }
            );

            await adminLoad();

            msg('Selling price updated.');
        });

        preview();
    }


    rf.elements.product_id.onchange = renderBatch;

    renderBatch();
};

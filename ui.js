
'use strict';

document.addEventListener('DOMContentLoaded', () => {

    // MENU CATEGORY FILTER
    const catalog = document.querySelector('#catalog');
    const bar = document.querySelector('#menu-tabs');

    if (catalog && bar) {

        let selected = 'All';

        const setup = () => {

            const groups = [...catalog.children]
                .filter(el =>
                    el.tagName === 'H3' &&
                    el.nextElementSibling?.classList.contains('products')
                )
                .map(h => ({
                    heading: h,
                    grid: h.nextElementSibling,
                    name: h.textContent
                }));

            if (!groups.length) {
                bar.hidden = true;
                return;
            }

            if (!groups.some(g => g.name === selected)) {
                selected = 'All';
            }

            const show = () => {

                groups.forEach(g => {
                    const visible =
                        selected === 'All' ||
                        g.name === selected;

                    g.heading.hidden = !visible;
                    g.grid.hidden = !visible;
                });

                [...bar.querySelectorAll('button')]
                    .forEach(b => {
                        const active =
                            b.textContent === selected;

                        b.classList.toggle('active', active);

                        b.setAttribute(
                            'aria-pressed',
                            String(active)
                        );
                    });
            };

            bar.replaceChildren(
                ...['All', ...groups.map(g => g.name)]
                    .map(name => {

                        const button =
                            document.createElement('button');

                        button.type = 'button';
                        button.textContent = name;

                        button.onclick = () => {
                            selected = name;
                            show();
                        };

                        return button;
                    })
            );

            bar.hidden = false;
            show();

            catalog.querySelectorAll('img')
                .forEach(img => {
                    img.loading = 'lazy';
                    img.decoding = 'async';
                });
        };

        new MutationObserver(setup).observe(
            catalog,
            { childList: true }
        );

        setup();
    }


    // MOBILE SHOPPING BAG COUNTER
    const count = document.querySelector('#count');
    const dock = document.querySelector('#dock-count');

    if (count && dock) {

        const sync = () => {

            const number =
                Number(count.textContent) || 0;

            dock.textContent =
                number + ' item' +
                (number === 1 ? '' : 's');
        };

        new MutationObserver(sync).observe(count, {
            childList: true,
            characterData: true,
            subtree: true
        });

        sync();
    }


    // ADMIN NAVIGATION STATE
    const tabs = document.querySelector('.tabs');

    if (tabs) {

        const sync = () => {

            tabs.querySelectorAll('[data-tab]')
                .forEach(button => {

                    button.setAttribute(
                        'aria-pressed',
                        String(
                            button.classList.contains('active')
                        )
                    );
                });
        };

        new MutationObserver(sync).observe(tabs, {
            subtree: true,
            attributes: true,
            attributeFilter: ['class']
        });

        sync();
    }

});

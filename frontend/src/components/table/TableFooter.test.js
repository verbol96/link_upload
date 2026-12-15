import { render, screen } from '@testing-library/react';
import { TableFooter } from './TableFooter';

test.each(['glossy', 'lustre'])('Итог %s исключает бумагу других продуктов в смешанном заказе', paper => {
    render(<TableFooter activeFilters={{ [paper]: true }} filteredOrders={[{ status: 1, photos: [
        { type: 'photo', paper, amount: 3, copies: 2 },
        { type: 'magnit', paper, amount: 10, copies: 1 },
        { type: 'holst', paper, amount: 1, copies: 1 },
        { type: 'poster', paper, amount: 2, copies: 1 }
    ] }]} />);
    expect(screen.getByText(`${paper} = 6шт`)).toBeTruthy();
});

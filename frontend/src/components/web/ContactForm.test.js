import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ContactForm } from './ContactForm';

jest.mock('react-input-mask', () => ({ mask, maskChar, ...props }) => <input {...props} />);

const noop = () => {};
const Form = ({ initial = '' }) => {
    const [other, setOther] = useState(initial);
    return <ContactForm FIO="" setFIO={noop} phone="" setPhone={noop} typePost="E" setTypePost={noop}
        city="" setCity={noop} adress="" setAdress={noop} postCode="" setPostCode={noop}
        oblast="" setOblast={noop} other={other} setOther={setOther} isHolst={() => false} calcDelivery={() => 0} />;
};

test('Редактирование середины примечания сохраняет текст и позицию курсора', () => {
    render(<Form initial="Первая строка\nВторая строка" />);
    const note = screen.getByPlaceholderText('Доп информация к заказу');
    note.focus();
    fireEvent.change(note, { target: { value: 'Пер!вая строка\nВторая строка', selectionStart: 4, selectionEnd: 4 } });
    expect(note.value).toBe('Пер!вая строка\nВторая строка');
    expect(note.selectionStart).toBe(4);
    expect(note.selectionEnd).toBe(4);
});

test('Высота растёт и уменьшается по содержимому с запасом на строку', () => {
    render(<Form />);
    const note = screen.getByPlaceholderText('Доп информация к заказу');
    note.style.lineHeight = '20px';
    note.style.borderWidth = '1px';
    Object.defineProperty(note, 'scrollHeight', { configurable: true, get: () => !note.value ? 24 : note.value.includes('\n') ? 84 : 44 });
    fireEvent.change(note, { target: { value: 'Примечание' } });
    expect(note.style.height).toBe('66px');
    fireEvent.change(note, { target: { value: 'Примечание\nВторая строка' } });
    expect(note.style.height).toBe('106px');
    fireEvent.change(note, { target: { value: '' } });
    expect(note.style.height).toBe('26px');
    expect(note.value).toBe('');
});

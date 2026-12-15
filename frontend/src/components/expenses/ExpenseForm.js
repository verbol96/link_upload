import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { $host } from '../../http';
import { EXPENSE_CATEGORIES, CATEGORY_GROUPS } from '../../lib/expenseCategories';
import { expenseDay, normalizeExpenseAmount, today } from '../../lib/expenseUtils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Button } from '../../ui/button';

const fieldClass = 'expenses-field';

export const ExpenseForm = ({ mode, expense, onClose, onSaved }) => {
    const [category, setCategory] = useState('photopaper');
    const [date, setDate] = useState(today);
    const [amount, setAmount] = useState('');
    const [title, setTitle] = useState('');
    const [saving, setSaving] = useState(false);
    const pending = useRef(false);
    const amountRef = useRef(null);
    const formRef = useRef(null);
    const edit = mode === 'edit';

    useEffect(() => {
        if (!mode) return;
        setCategory(expense?.category || 'photopaper');
        setDate(mode === 'edit' && expense ? expenseDay(expense) : today());
        setAmount(expense ? String(expense.amount) : '');
        setTitle(expense?.title || '');
    }, [mode, expense]);

    const save = async () => {
        if (pending.current || !formRef.current.reportValidity()) return;
        const normalized = normalizeExpenseAmount(amount);
        if (!normalized) {
            toast.error('Введите сумму больше 0 с точностью до копейки');
            amountRef.current?.focus();
            return;
        }
        pending.current = true;
        setSaving(true);
        try {
            const payload = { category, expenseDate: date, amount: normalized, title: title.trim() || null };
            const { data } = edit
                ? await $host.put(`api/expense/update/${expense.id}`, payload)
                : await $host.post('api/expense/add', payload);
            onSaved(data, edit);
            onClose();
        } catch (error) {
            toast.error(error.response?.data?.error || 'Не удалось сохранить расход. Попробуйте ещё раз');
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return (
        <Dialog open={Boolean(mode)} onOpenChange={open => { if (!open && !pending.current) onClose(); }}>
            <DialogContent className="expenses-form w-[calc(100%-24px)] max-w-[440px] max-h-[90dvh] overflow-y-auto rounded-xl p-5 sm:p-6">
                <DialogHeader>
                    <DialogTitle>{edit ? 'Редактировать расход' : mode === 'repeat' ? 'Повторить расход' : 'Добавить расход'}</DialogTitle>
                    <DialogDescription className="sr-only">Категория, дата покупки, сумма и заметка о расходе</DialogDescription>
                </DialogHeader>
                <form ref={formRef} onSubmit={event => { event.preventDefault(); save(); }} className="space-y-4">
                    <div className="space-y-1.5">
                        <label htmlFor="expense-category" className="text-xs font-medium text-slate-600">Категория</label>
                        <select id="expense-category" value={category} onChange={event => setCategory(event.target.value)} disabled={saving} className={fieldClass}>
                            {Object.entries(CATEGORY_GROUPS).map(([group, info]) => (
                                <optgroup key={group} label={info.name}>
                                    {Object.entries(EXPENSE_CATEGORIES).filter(([, item]) => item.group === group).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
                                </optgroup>
                            ))}
                        </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <label htmlFor="expense-date" className="text-xs font-medium text-slate-600">Дата расхода</label>
                            <Input id="expense-date" type="date" required value={date} onChange={event => setDate(event.target.value)} disabled={saving} className={`${fieldClass} min-w-0`} />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="expense-amount" className="text-xs font-medium text-slate-600">Сумма, р</label>
                            <Input ref={amountRef} id="expense-amount" type="text" inputMode="decimal" required autoFocus placeholder="0,00" value={amount} onChange={event => setAmount(event.target.value)} disabled={saving} className={fieldClass} />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="expense-note" className="text-xs font-medium text-slate-600">Заметка</label>
                        <Input id="expense-note" value={title} onChange={event => setTitle(event.target.value)} maxLength={200} disabled={saving} placeholder="Например, бумага Fujifilm, 2 рулона" className={fieldClass} />
                    </div>
                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                        <Button type="button" variant="ghost" onClick={onClose} disabled={saving} className="mr-auto h-9 px-2 text-xs">Отмена</Button>
                        <Button type="submit" disabled={saving} className="expenses-form-save">{saving ? 'Сохранение…' : 'Сохранить'}</Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
};

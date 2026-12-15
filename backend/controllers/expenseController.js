const { Expense } = require('../models/models');
const { Op } = require('sequelize');

// ============ ВАЛИДНЫЕ КАТЕГОРИИ ============
// ⚠️ Дублируем список с фронта — для защиты на бэке
const VALID_CATEGORIES = [
    // Производственные
    'photopaper', 'chemistry', 'water', 'ink', 'canvas',
    'plotter_paper', 'stretchers', 'photo_frames', 'packaging', 'other_materials',

    // Административные
    'shipping', 'taxes', 'rent', 'ads', 'site', 'salary',
    'partnerPayments', 'equipment', 'household', 'other_expenses',
];

// ============ ПРОИЗВОДСТВЕННЫЕ КАТЕГОРИИ ============
// Для расчёта "производственные vs административные"
const PRODUCTION_CATEGORIES = [
    'photopaper', 'chemistry', 'water', 'ink', 'canvas',
    'plotter_paper', 'stretchers', 'photo_frames', 'packaging', 'other_materials',
];

const values = require('../services/expenseValues');

function whereFor(query) {
    const where = {};
    const from = query.from ? values.rangeDate(query.from) : null;
    const to = query.to ? values.rangeDate(query.to) : null;
    if (from && to && from > to) throw Object.assign(new Error('Начало периода позже окончания'), { status: 400 });
    if (from || to) {
        where.expenseDate = {};
        if (from) where.expenseDate[Op.gte] = from;
        if (to) where.expenseDate[Op.lte] = to;
    }
    if (query.category && query.category !== 'all') {
        if (!VALID_CATEGORIES.includes(query.category)) throw Object.assign(new Error('Неизвестная категория'), { status: 400 });
        where.category = query.category;
    }
    return where;
}

const publicExpense = expense => {
    const data = expense.toJSON();
    return { ...data, amount: Number(data.amount) };
};

function sendError(res, error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Expense error:', error.message);
    return res.status(500).json({ error: 'Не удалось обработать расходы. Попробуйте ещё раз' });
}

class ExpenseController {
    async getAll(req, res) {
        try {
            const expenses = await Expense.findAll({ where: whereFor(req.query), order: [['expenseDate', 'DESC'], ['createdAt', 'DESC']] });
            return res.json(expenses.map(publicExpense));
        } catch (error) { return sendError(res, error); }
    }

    async add(req, res) {
        try {
            const { category, amount, title, expenseDate } = req.body;
            if (!VALID_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Неизвестная категория' });
            const expense = await Expense.create({
                category, amount: values.amount(amount), title: values.title(title),
                expenseDate: expenseDate === undefined ? values.today() : values.expenseDate(expenseDate)
            });
            return res.json(publicExpense(expense));
        } catch (error) { return sendError(res, error); }
    }

    async update(req, res) {
        try {
            const { category, amount, title, expenseDate } = req.body;
            const updateData = {};
            if (category !== undefined) {
                if (!VALID_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Неизвестная категория' });
                updateData.category = category;
            }
            if (amount !== undefined) updateData.amount = values.amount(amount);
            if (title !== undefined) updateData.title = values.title(title);
            if (expenseDate !== undefined) updateData.expenseDate = values.expenseDate(expenseDate);
            const expense = await Expense.findByPk(req.params.id);
            if (!expense) return res.status(404).json({ error: 'Расход не найден' });
            await expense.update(updateData);
            return res.json(publicExpense(expense));
        } catch (error) { return sendError(res, error); }
    }

    async delete(req, res) {
        try {
            const expense = await Expense.findByPk(req.params.id);
            if (!expense) return res.status(404).json({ error: 'Расход не найден' });
            await expense.destroy();
            return res.json({ ok: true, id: req.params.id });
        } catch (error) { return sendError(res, error); }
    }

    async getStats(req, res) {
        try {
            const expenses = await Expense.findAll({ where: whereFor(req.query) });
            const byCategory = {};
            let total = 0;
            let totalProduction = 0;
            for (const expense of expenses) {
                const cents = values.amountInCents(expense.amount);
                total += cents;
                byCategory[expense.category] = (byCategory[expense.category] || 0) + cents;
                if (PRODUCTION_CATEGORIES.includes(expense.category)) totalProduction += cents;
            }
            return res.json({
                total: total / 100, totalProduction: totalProduction / 100,
                totalAdmin: (total - totalProduction) / 100, count: expenses.length,
                byCategory: Object.entries(byCategory).map(([key, value]) => ({ key, value: value / 100 })).sort((a, b) => b.value - a.value)
            });
        } catch (error) { return sendError(res, error); }
    }
}

module.exports = new ExpenseController();

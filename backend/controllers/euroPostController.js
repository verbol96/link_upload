const axios = require('axios');
const { Op } = require('sequelize');
const {Order, LogUser, sequelize} = require('../models/models')
const { issueGiftInvoice, checkGiftInvoice, cancelGiftInvoice, recordGiftPaymentNotice } = require('../services/giftFulfillment');
const { euroPostClientHistory } = require('../services/euroPostClientHistory');
require('dotenv').config()

const epApi = axios.create({
    baseURL: 'https://api-kassa.evropochta.by',
    headers: {
        Token: process.env.TOKEN_EP
    },
    timeout: 15000
});

const clientHistoryCache = new Map();
const getClientHistory = number => {
    const now = Date.now();
    const cached = clientHistoryCache.get(number);
    if (cached?.expires > now) return cached.request;
    clientHistoryCache.delete(number);
    if (clientHistoryCache.size >= 200) clientHistoryCache.delete(clientHistoryCache.keys().next().value);
    const request = epApi.get('/api/external/postal/history', { params: { number } })
        .then(({ data }) => {
            if (!Array.isArray(data)) throw new Error('Неизвестный формат истории Европочты');
            return euroPostClientHistory(data);
        });
    const entry = { request, expires: now + 120000 };
    clientHistoryCache.set(number, entry);
    request.catch(() => { entry.expires = Date.now() + 15000; });
    return request;
};

class euroPostController {

  getListOps = async (req, res) => {
      try {
          const { data } = await epApi.get('/api/external/stores');
          return res.json(data);
      } catch (error) {
          return res.status(502).json({
              error: 'Ошибка получения списка отделений'
          });
      }
  }

  sendOrder = async (req, res) => {
      const { sum, typePost, OPS, phone, name1, name2 } = req.body;

      const payload = {
          delivery_type: 1,
          weight: 0.5,
          is_auto_delivery: false,

          payment_amount: typePost === 'E1' ? 0 : Number(sum),
          declared_amount: Number(sum),

          packing_payer: 0,
          shipment_payer: 1,
          cash_on_delivery_payer: 1,

          store_id_start: 40130050,
          store_id_finish: Number(OPS),

          receiver_phone_number: String(phone).replace(/\D/g, ''),
          receiver_surname: name1,
          receiver_name: name2
      };

      try {
          const { data } = await epApi.post(
              '/api/external/postal/create',
              payload
          );

          return res.json(data);
      } catch (error) {
          console.error('Ошибка создания ПчО:', error.response?.data || error.message);

          return res.status(error.response?.status || 502).json({
              message: error.response?.data?.message || error.message
          });
      }
  }

  getOrderHistory = async (req, res) => {
    const { number } = req.query;

    if (typeof number !== 'string' || !number.trim()) {
        return res.status(400).json({
            message: 'Необходимо передать трек-номер'
        });
    }

    try {
        const { data } = await epApi.get(
            '/api/external/postal/history',
            {
                params: { number: number.trim() }
            }
        );

        return res.json(data);
    } catch (error) {
        return res.status(error.response?.status || 502).json({
            message: error.response?.data?.message ||
                'Ошибка получения истории отправления',
            details: error.response?.data || error.message
        });
    }
  }

  getClientOrderHistory = async (req, res) => {
    const { id } = req.params;
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
        return res.status(404).json({ message: 'Отправление не найдено' });
    }

    try {
        const order = await Order.findOne({
            where: { id, userId: req.user.id, typePost: ['E', 'E1'] },
            attributes: ['codeOutside'],
        });
        const number = order?.codeOutside?.trim().toUpperCase();
        if (!number) return res.status(404).json({ message: 'Отправление не найдено' });
        return res.json({ number, history: await getClientHistory(number) });
    } catch (error) {
        if (error.response?.status === 404) return res.status(404).json({ message: 'Европочта пока не нашла отправление' });
        return res.status(502).json({ message: 'Не удалось получить историю Европочты. Попробуйте позже.' });
    }
  }

  checkOrder = async (req, res) => {
      const { number } = req.body;

      try {
          const { data } = await epApi.get(
              `/api/external/postal/${encodeURIComponent(number)}`
          );

          return res.json(data);
      } catch (error) {
          return res.status(error.response?.status || 502).json({
              error: 'Ошибка получения отправления',
              details: error.response?.data || error.message
          });
      }
  }

  changeStatusEP = async (req, res) => {
    const { list } = req.body;

    if (!Array.isArray(list) || list.some(item => typeof item !== 'string')) {
      return res.status(400).json({ error: 'Передайте список трек-номеров' });
    }
    const numbers = [...new Set(list.map(item => item.trim()).filter(Boolean))];
    if (numbers.some(number => number.length > 255)) {
      return res.status(400).json({ error: 'Некорректный трек-номер' });
    }
    try {
      await sequelize.transaction(async transaction => {
        let updated = 0;
        for (const number of numbers) {
          const [count] = await Order.update(
            { status: 6 },
            { where: { codeOutside: number, typePost: ['E', 'E1'] }, transaction }
          );
          updated += count;
        }
        await LogUser.create({
          event: 'ep_status_reconciled', eventType: 'info',
          phone: req.account.phone, page: req.user.id, photosCount: updated
        }, { transaction });
      });

      return res.status(200).json('ok');
    } catch (error) {
      console.error('Ошибка обновления статуса:', error);
      return res.status(500).json({ error: 'Ошибка обновления статуса' });
    }
  };

  getLabel = async (req, res) => {
    const { number } = req.params;

    try {
        const { data } = await epApi.get(
            `/api/external/label/thermal/${encodeURIComponent(number)}`,
            {
                responseType: 'arraybuffer',
                headers: {
                    Accept: 'application/pdf'
                }
            }
        );

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'inline; filename=label.pdf');
        return res.send(Buffer.from(data));

    } catch (error) {
        return res.status(error.response?.status || 500).json({
            message: 'Ошибка получения ярлыка'
        });
    }
};



  // Поиск счёта ограничен номером существующего заказа LINK.
  findInvoiceOrder = async (value, res) => {
    if (!['string', 'number'].includes(typeof value) || !/^\d+$/.test(String(value))
        || Number(value) < 1 || Number(value) > 2147483647) {
      res.status(400).json({ error: 'Некорректный номер заказа' });
      return null;
    }
    const order = await Order.findOne({ where: { order_number: Number(value) } });
    if (!order) res.status(404).json({ error: 'Заказ не найден' });
    return order;
  };

  getInvoicesPay = async (req, res) => {
    const token = process.env.TOKEN_PAY;
    const url = 'https://api.express-pay.by/v1/invoices/';
    try {
      const order = await this.findInvoiceOrder(req.body.No, res);
      if (!order) return;
      if (order.origin === 'gift') return res.json(await checkGiftInvoice(order.id));
      const { data: invoices } = await axios.get(url, { params: { token, AccountNo: order.order_number } });
      const invoice = invoices?.Items?.at(-1);
      if (!invoice?.InvoiceNo) return res.status(404).json({ error: 'Счёт не найден' });
      const { data } = await axios.get(`${url}${encodeURIComponent(invoice.InvoiceNo)}/status`, { params: { token } });
      if (['3', '6'].includes(String(data.Status))) {
        await Order.update({ isPayment: 'paid' }, { where: { id: order.id } });
      }
      return res.json(data);
    } catch (error) {
      return res.status(error.status || 502).json({ error: error.status ? error.message : 'Не удалось проверить счёт' });
    }
  };

  addInvoicesPay = async (req, res) => {
    const { AccountNo, Amount, Info } = req.body;
    const token = process.env.TOKEN_PAY;
    try {
      const order = await this.findInvoiceOrder(AccountNo, res);
      if (!order) return;
      if (order.origin === 'gift') return res.json(await issueGiftInvoice(order.id));
      const { data } = await axios.post('https://api.express-pay.by/v1/invoices/',
        { AccountNo: order.order_number, Amount, Currency: '933', Info }, { params: { token } });
      if (data?.InvoiceNo) {
        await Order.update({ isPayment: 'wait' }, { where: { id: order.id } });
      }
      return res.json(data);
    } catch (error) {
      return res.status(error.status || 502).json({ error: error.status ? error.message : 'Не удалось создать счёт' });
    }
  };

  delInvoicesPay = async (req, res) => {
    // Поле InvoiceNo в запросе интерфейса содержит номер заказа.
    const token = process.env.TOKEN_PAY;
    const url = 'https://api.express-pay.by/v1/invoices/';
    try {
      const order = await this.findInvoiceOrder(req.body.InvoiceNo, res);
      if (!order) return;
      if (order.origin === 'gift') return res.json(await cancelGiftInvoice(order.id));
      const { data: invoices } = await axios.get(url, { params: { token, AccountNo: order.order_number } });
      const invoice = invoices?.Items?.[0];
      if (!invoice?.InvoiceNo) return res.status(404).json({ error: 'Счёт не найден' });
      const { data } = await axios.delete(`${url}${encodeURIComponent(invoice.InvoiceNo)}`, { params: { token } });
      await Order.update({ isPayment: 'none' }, { where: { id: order.id } });
      return res.json(data);
    } catch (error) {
      return res.status(error.status || 502).json({ error: error.status ? error.message : 'Не удалось отменить счёт' });
    }
  };

payNotice = async (req, res) => {
    const { Data } = req.body;

    let parsedData;
    if (typeof Data === 'string') {
        parsedData = JSON.parse(Data);
    } else {
        parsedData = Data;
    }

    const AccountNo = parsedData.AccountNo;

    if (parsedData.CmdType === 1) {
        const gift = await Order.findOne({ where: { order_number: AccountNo, origin: 'gift' }, attributes: ['id'] });
        if (gift) {
            await recordGiftPaymentNotice(gift.id);
            return res.status(200).json('ok');
        }
        await Order.update(
            { isPayment: 'paid' },
            { where: { order_number: AccountNo, isPayment: { [Op.ne]: 'cancelled' } } }
        );
    }

    return res.status(200).json('ok');
};


  
  
}

module.exports = new euroPostController();

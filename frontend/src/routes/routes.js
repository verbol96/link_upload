import Bonuses from "../pages/Bonuses"
import Setting from "../pages/Setting"
import Statistic from "../pages/Statistic"
import Table from "../pages/Table"
import Tennis from "../pages/Tennis"
import Web from "../pages/Web"
import Cloud from "../pages/Cloud"
import Users from "../pages/Users"
import { Auth } from "../pages/Auth"
import History from "../components/tools/History"
import RedactorPhoto from "../pages/RedactorPhoto"
import Partners from "../pages/Partners"
import Expenses from "../pages/Expenses"
import MyFiles from "../pages/MyFiles"
import Tools from "../pages/Tools"
import Logs from "../pages/Logs"
import MyOrders from "../pages/MyOrders"
import Gifts from "../pages/Gifts"
import MyProfile from "../pages/MyProfile"
import Templates from "../pages/Templates"
import Contacts from "../pages/Contacts"
import {EditorAI} from "../pages/EditorAI"

// ============================================================
// Маппинг: путь → компонент.
// Используется в AppRouter для построения маршрутов.
// Права доступа (кто какие пути видит) — в src/lib/access.js
// ============================================================
export const COMPONENT_MAP = {
    '/table':      Table,
    '/tennis':     Tennis,
    '/redactor':   RedactorPhoto,
    '/users':      Users,
    '/cloud':      Cloud,
    '/myOrders':   MyOrders,
    '/gifts':      Gifts,
    '/myProfile':  MyProfile,
    '/myFiles':    MyFiles,
    '/web':        Web,
    '/bonuses':    Bonuses,
    '/partners':   Partners,
    '/expenses':   Expenses,
    '/statistic':  Statistic,
    '/setting':    Setting,
    '/history':    History,
    '/auth':       Auth,
    '/tools':      Tools,
    '/logs':       Logs,
    '/templates':  Templates,
    '/contacts':   Contacts,
    '/EditorAI': EditorAI,
};

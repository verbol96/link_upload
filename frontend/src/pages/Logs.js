import { NavBar } from '../components/admin/NavBar';
import LogsUser from '../components/tools/LogsUser';

export default function Logs() {
    return (
        <div className="flex min-h-screen flex-col bg-[#F5F6F8]">
            <NavBar />
            <main className="mx-auto w-full min-w-0 flex-1 px-2 py-3 md:w-[90%] md:px-0 md:py-5">
                <LogsUser />
            </main>
        </div>
    );
}

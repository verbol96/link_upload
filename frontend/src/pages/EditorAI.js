import React from 'react';

import { EditorFolder } from '../components/editorAI/EditorFolder';
import { EditorOrder } from '../components/editorAI/EditorOrder';

export const EditorAI = () => {
    const params = new URLSearchParams(
        window.location.search
    );

    const orderId = params.get('orderId');
    const folderId = params.get('folderId');

    if (orderId) {
        return (
            <EditorOrder
                key={orderId}
                orderId={orderId}
            />
        );
    }

    return (
        <EditorFolder
            key={folderId || 'local'}
            folderId={folderId}
        />
    );
};
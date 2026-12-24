
import React, { useState, useEffect, useMemo } from 'react';
import { useAtom, useAtomValue } from 'jotai/react';
import { inventoryAtom, storeInventoryAtom, exchangeRateAtom } from '../../lib/atoms';
import { supabase } from '../../lib/supabase';
import { Save, X, Edit2, Trash2 } from 'lucide-react';
import { Key, Input, Select } from '../../components/ui';
import { toast } from '../onyxIsland/notify/toast';
import { calculateCodesAndPrices, normalizeInventoryData } from '../../lib/utils';
import { tr, trf } from '../../lib/i18n';
import { el } from '../../lib/i18nEnums';
import { useDatabase } from '../../lib/hooks';

interface DBItem {
    id: string;
    item_id: string;
    status: string;
    vendor_id?: string;
    pay_req?: string;
    description?: string;
    short_description?: string;
    material?: string;
    shape?: string;
    color?: string;
    price_mxn?: number;
    quantity?: number;
    weight_kg?: number;
    width_cm?: number;
    height_cm?: number;
    length_cm?: number;
    workbook?: string;
    is_hidden?: boolean;
    [key: string]: any;
}

export function DataBaseArtifact() {
    const db = useDatabase();
    const [inventory] = useAtom(inventoryAtom);
    const [storeInventory] = useAtom(storeInventoryAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom);
    
    const [search, setSearch] = useState('');
    const [vendorFilter, setVendorFilter] = useState('All');
    const [statusFilter, setStatusFilter] = useState('All');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editValues, setEditValues] = useState<Partial<DBItem>>({});
    const [isSaving, setIsSaving] = useState<string | null>(null);

    // Combine all unique records from both atoms
    const allItems = useMemo(() => {
        const combined = [...(inventory || []), ...(storeInventory || [])];
        const unique = new Map<string, any>();
        combined.forEach(item => {
            const data = { ...(item?.data || item) };
            const id = data?.id || item?.id || item?.row;
            if (data && id !== undefined && id !== null) {
                data.id = String(id);
                unique.set(data.id, data);
            }
        });
        return Array.from(unique.values()) as DBItem[];
    }, [inventory, storeInventory]);


    const filteredItems = useMemo(() => {
        return allItems.filter(item => {
            const matchesSearch = 
                String(item.item_id || '').toLowerCase().includes(search.toLowerCase()) ||
                String(item.description || '').toLowerCase().includes(search.toLowerCase()) ||
                String(item.material || '').toLowerCase().includes(search.toLowerCase()) ||
                String(item.shape || '').toLowerCase().includes(search.toLowerCase()) ||
                String(item.color || '').toLowerCase().includes(search.toLowerCase());
            
            const vendor = item.item_id?.includes('-') ? item.item_id.split('-')[0] : (item.item_id?.startsWith('GE') ? 'GE' : 'Unknown');
            const matchesVendor = vendorFilter === 'All' || vendor === vendorFilter;
            const matchesStatus = statusFilter === 'All' || item.status === statusFilter;

            return matchesSearch && matchesVendor && matchesStatus;
        }).sort((a, b) => {
            const dateA = new Date(a.created_at || a.timestamp || 0).getTime();
            const dateB = new Date(b.created_at || b.timestamp || 0).getTime();
            return dateB - dateA;
        });
    }, [allItems, search, vendorFilter, statusFilter]);

    const activeVendors = useMemo(() => {
        const set = new Set<string>(['All']);
        allItems.forEach(item => {
            const v = item.item_id?.includes('-') ? item.item_id.split('-')[0] : (item.item_id?.startsWith('GE') ? 'GE' : null);
            if (v) set.add(v);
        });
        return Array.from(set).sort();
    }, [allItems]);

    const statuses = useMemo(() => {
        const set = new Set<string>(['All']);
        allItems.forEach(item => {
            if (item.status) set.add(item.status);
        });
        return Array.from(set).sort();
    }, [allItems]);

    const handleStartEdit = (item: DBItem) => {
        setEditingId(item.id);
        setEditValues({ ...item });
    };

    const handleCancelEdit = () => {
        setEditingId(null);
        setEditValues({});
    };

    const handleSave = async (id: string) => {
        setIsSaving(id);
        try {
            const { id: itemId, ...updateData } = editValues as DBItem;
            const cleanUpdate: any = {};
            [
                'item_id', 'status', 'pay_req', 'material', 'description', 
                'price_mxn', 'shape', 'color', 'quantity', 'weight_kg', 
                'width_cm', 'height_cm', 'length_cm', 'workbook'
            ].forEach(key => {
                if (updateData[key] !== undefined) cleanUpdate[key] = updateData[key];
            });
            
            const { data, error } = await supabase
                .from('inventory')
                .update(cleanUpdate)
                .eq('id', id)
                .select()
                .single();

            if (error) throw error;
            
            // Instantly update RxDB so the UI reflects changes without waiting for Realtime
            if (db && data) {
                try {
                    const existing = await db.inventory.findOne(id).exec();
                    if (existing) {
                        await existing.patch(data);
                    }
                } catch(e) { console.error("Local db patch failed", e); }
            }
            
            toast.success(tr('Item saved'));
            setEditingId(null);
            setEditValues({});
        } catch (err: any) {
            toast.error(err.message || tr('Save failed'));
        } finally {
            setIsSaving(null);
        }
    };

    const handleDelete = async (id: string, itemId: string) => {
        if (!confirm(trf('Delete item {id} permanently?', { id: itemId }))) return;
        const tid = toast.loading(tr('Deleting…'));
        try {
            const { error } = await supabase.from('inventory').delete().eq('id', id);
            if (error) throw error;
            toast.success(tr('Item deleted'), { id: tid });
        } catch (err: any) {
            toast.error(err.message || tr('Delete failed'), { id: tid });
        }
    };

    const handleFieldChange = (field: keyof DBItem, value: any) => {
        setEditValues(prev => ({ ...prev, [field]: value }));
    };

    const input = (field: string, label: string, type: 'text' | 'number' = 'text', value = editValues[field]) => (
        <Input
            type={type}
            step={type === 'number' ? 'any' : undefined}
            aria-label={label}
            value={value || ''}
            onChange={(e) => handleFieldChange(field, type === 'number' ? Number(e.target.value) : e.target.value)}
        />
    );

    return (
        <section className="gb-card">
            <div className="gb-head">
                <h2>{tr('Records')}</h2>
                <span className="gb-dim gb-num">{trf('{shown} of {total}', { shown: filteredItems.length, total: allItems.length })}</span>
            </div>

            <div className="ctl-filters">
                <Input type="search" aria-label={tr('Search items')} placeholder={tr('Search items')} value={search} onChange={(e) => setSearch(e.target.value)} />
                <Select
                    aria-label={tr('Status')}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    options={statuses.map(s => ({ value: s, label: s === 'All' ? tr('All statuses') : String(el(s)) }))}
                />
                <Select
                    aria-label={tr('Vendor')}
                    value={vendorFilter}
                    onChange={(e) => setVendorFilter(e.target.value)}
                    options={activeVendors.map(v => ({ value: v, label: v === 'All' ? tr('All vendors') : v }))}
                />
            </div>

            <div className="ctl-table" role="region" aria-label={tr('Records')} tabIndex={0}>
                <table className="gb-num">
                    <thead>
                        <tr>
                            <th>{tr('Unit ID')}</th>
                            <th>{tr('Tag ID')}</th>
                            <th>{tr('Status')}</th>
                            <th>{tr('Shape')}</th>
                            <th>{tr('Material')}</th>
                            <th>{tr('Color')}</th>
                            <th>{tr('Price (MXN)')}</th>
                            <th>{tr('AQ code')}</th>
                            <th>{tr('LD code')}</th>
                            <th>{tr('Retail (USD)')}</th>
                            <th>{tr('Qty')}</th>
                            <th>{tr('Weight (kg)')}</th>
                            <th>{tr('Size (cm)')}</th>
                            <th>{tr('Payment request')}</th>
                            <th>{tr('Workbook')}</th>
                            <th>{tr('Description')}</th>
                            <th>{tr('Actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredItems.map(item => {
                            const isEditing = editingId === item.id;
                            const isCurrentSaving = isSaving === item.id;
                            const codes = calculateCodesAndPrices(item, exchangeRate, item.workbook || 'V326');
                            const description = item.description || item.short_description;

                            return (
                                <tr key={item.id}>
                                    <td>{isEditing ? input('item_id', tr('Unit ID')) : <b>{item.item_id}</b>}</td>
                                    <td>{codes.bookBarcode}</td>
                                    <td>
                                        {isEditing ? (
                                            <Select
                                                aria-label={tr('Status')}
                                                value={editValues.status || ''}
                                                onChange={(e) => handleFieldChange('status', e.target.value)}
                                                options={statuses.filter(s => s !== 'All').map(s => ({ value: s, label: String(el(s)) }))}
                                            />
                                        ) : el(item.status)}
                                    </td>
                                    <td>{isEditing ? input('shape', tr('Shape')) : item.shape || '—'}</td>
                                    <td>{isEditing ? input('material', tr('Material')) : item.material || '—'}</td>
                                    <td>{isEditing ? input('color', tr('Color')) : item.color || '—'}</td>
                                    <td>{isEditing ? input('price_mxn', tr('Price (MXN)'), 'number') : item.price_mxn != null ? `$${Number(item.price_mxn).toLocaleString()}` : '—'}</td>
                                    <td>{codes.bookAqCode}</td>
                                    <td>{codes.bookLandCode}</td>
                                    <td>${codes.bookRetail}</td>
                                    <td>{isEditing ? input('quantity', tr('Qty'), 'number') : item.quantity ?? '—'}</td>
                                    <td>{isEditing ? input('weight_kg', tr('Weight (kg)'), 'number') : item.weight_kg || '—'}</td>
                                    <td>
                                        {isEditing ? (
                                            <div className="ctl-size">
                                                {input('width_cm', tr('Width'), 'number')}
                                                {input('length_cm', tr('Length'), 'number')}
                                                {input('height_cm', tr('Height'), 'number')}
                                            </div>
                                        ) : `${item.width_cm || '—'} × ${item.length_cm || '—'} × ${item.height_cm || '—'}`}
                                    </td>
                                    <td>{isEditing ? input('pay_req', tr('Payment request')) : item.pay_req || '—'}</td>
                                    <td>{isEditing ? input('workbook', tr('Workbook')) : item.workbook || '—'}</td>
                                    <td>
                                        {isEditing
                                            ? input('description', tr('Description'), 'text', editValues.description || editValues.short_description)
                                            : <span className="ctl-desc" title={description}>{description || '—'}</span>}
                                    </td>
                                    <td>
                                        <div className="ctl-acts">
                                            {isEditing ? (
                                                <>
                                                    <Key variant="go" iconOnly icon={<Save size={16} />} label={tr('Save changes')} busy={isCurrentSaving} onClick={() => handleSave(item.id)} />
                                                    <Key variant="quiet" iconOnly icon={<X size={16} />} label={tr('Cancel')} disabled={isCurrentSaving} onClick={handleCancelEdit} />
                                                </>
                                            ) : (
                                                <>
                                                    <Key variant="quiet" iconOnly icon={<Edit2 size={16} />} label={tr('Edit')} onClick={() => handleStartEdit(item)} />
                                                    <Key variant="quiet" iconOnly icon={<Trash2 size={16} />} label={tr('Delete')} onClick={() => handleDelete(item.id, item.item_id)} />
                                                </>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {filteredItems.length === 0 && <p className="gb-note">{tr('No items match these filters.')}</p>}
        </section>
    );
}

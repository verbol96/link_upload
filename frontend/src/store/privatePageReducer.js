const SET_USER = "SET_USER"
const CHANGE_NAME = 'CHANGE_NAME'
const UPDATE_ORDER = 'UPDATE_ORDER'
const DELETE_ORDER = 'DELETE_ORDER';


const defaultState = {
    user: [],
    order: []
}

export default function privatePageReducer(state = defaultState, action) {
    switch (action.type) {
        case SET_USER: return {...state,   user: action.payload.user, 
                                            order: action.payload.orders
                                          }
        case 'SET_PRIVATE_ORDERS':
            return state.user?.id === action.payload.userId
                ? { ...state, order: action.payload.orders } : state;
        case 'CHANGE_SETTLEMENT_DATE':
            return state.user.id === action.payload.userId
                ? { ...state, user: { ...state.user, lastSettlementDate: action.payload.date } } : state;
        case CHANGE_NAME: return {...state, user: {...state.user, FIO: action.payload}}

        case UPDATE_ORDER:
            return {
                ...state,
                order: state.order.map(el => {
                    if (el.id === action.payload.orderId) {
                        return { 
                            ...el, 
                            ...action.payload.data
                        };
                    }
                    return el;
                }),
            };
        case DELETE_ORDER: 
            return {
                ...state,
                order: state.order.filter(order => order.id !== action.payload)
            };
      
        default:
            return state
    }
}   

export const setUser = (data) => ({type: SET_USER, payload: data})
export const setPrivateOrders = (userId, orders) => ({ type: 'SET_PRIVATE_ORDERS', payload: { userId, orders } });
export const changeName = (data) => ({type: CHANGE_NAME, payload: data})
export const updateOrderPrivate = (orderId, data) =>({type: 'UPDATE_ORDER', payload: {orderId, data}})
export const deleteOrder = (orderId) => ({type: DELETE_ORDER, payload: orderId});

export const changeSettlementDate = (userId, date) => ({ type: 'CHANGE_SETTLEMENT_DATE', payload: { userId, date } });

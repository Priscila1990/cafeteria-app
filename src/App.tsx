import React, { useState, useEffect, useCallback } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot, collection, getDocs, setLogLevel, addDoc } from 'firebase/firestore'; 
import type { Firestore, QuerySnapshot, DocumentData } from 'firebase/firestore';

// ----------------------
// 1. Definições de Tipos (Interface)
// ----------------------

interface MenuItem {
  id: string;
  category: string;
  icon: 'Coffee' | 'Cake' | 'GlassWater' | 'IceCream' | 'Donut' | 'Salad' | string;
  name: string;
  description: string;
  price: number;
  image: string;
}

// Omitindo 'id' para o estado do formulário de novo item, já que o Firestore gerará um.
type NewItemForm = Omit<MenuItem, 'id'>;

interface MenuData {
  [category: string]: MenuItem[];
}

// Interface para estender o objeto window e tipar as variáveis globais injetadas
interface CustomWindow extends Window {
  __app_id?: string;
  __firebase_config?: string; // JSON string
  __initial_auth_token?: string;
}

// ----------------------
// 2. Dados Iniciais (Seeding)
// ----------------------

const initialMenuData: MenuItem[] = [
  { id: 'expresso', category: 'Cafés Clássicos', icon: 'Coffee', name: 'Espresso', description: 'O clássico shot concentrado e intenso.', price: 6.00, image: 'https://placehold.co/100x100/1c1917/FFFFFF?text=Espresso' },
  { id: 'americano', category: 'Cafés Clássicos', icon: 'Coffee', name: 'Americano', description: 'Espresso diluído em água quente.', price: 8.00, image: 'https://placehold.co/100x100/1c1917/FFFFFF?text=Americano' },
  { id: 'cappuccino', category: 'Bebidas Especiais', icon: 'Coffee', name: 'Cappuccino', description: 'Espresso, leite vaporizado e espuma cremosa.', price: 12.00, image: 'https://placehold.co/100x100/52525b/FFFFFF?text=Cappuccino' },
  { id: 'mocaccino', category: 'Bebidas Especiais', icon: 'Coffee', name: 'Mocaccino', description: 'Latte com deliciosa calda de chocolate.', price: 14.00, image: 'https://placehold.co/100x100/52525b/FFFFFF?text=Mocaccino' },
  { id: 'suco_laranja', category: 'Bebidas Geladas', icon: 'GlassWater', name: 'Suco de Laranja', description: 'Natural e refrescante.', price: 10.00, image: 'https://placehold.co/100x100/fb923c/FFFFFF?text=Suco' },
  { id: 'refri', category: 'Bebidas Geladas', icon: 'GlassWater', name: 'Refrigerante', description: 'Latas diversas (Coca, Guaraná, etc.).', price: 7.00, image: 'https://placehold.co/100x100/ef4444/FFFFFF?text=Refri' },
  { id: 'cenoura', category: 'Bolos e Fatias', icon: 'Cake', name: 'Bolo de Cenoura', description: 'Com calda cremosa de chocolate.', price: 14.00, image: 'https://placehold.co/100x100/fde047/000000?text=Cenoura' },
  { id: 'limao', category: 'Tortas e Sobremesas', icon: 'IceCream', name: 'Torta de Limão', description: 'Merengue tostado e recheio azedinho.', price: 17.00, image: 'https://placehold.co/100x100/94a3b8/FFFFFF?text=Torta' },
  { id: 'brownie', category: 'Tortas e Sobremesas', icon: 'IceCream', name: 'Brownie', description: 'Quente e úmido, servido com sorvete opcional.', price: 15.00, image: 'https://placehold.co/100x100/44403c/FFFFFF?text=Brownie' },
];

// Mapeamento simples de ícones para emojis (para evitar dependências externas no single-file)
const iconMap: { [key: string]: string } = {
    Coffee: '☕',
    Cake: '🍰',
    GlassWater: '🥤',
    IceCream: '🍦',
    Donut: '🍩',
    Salad: '🥗',
    default: '✨'
};

// ----------------------
// 3. Componente Principal App
// ----------------------

const customWindow = window as CustomWindow;

const App: React.FC = () => {
  const appId = customWindow.__app_id || 'default-app-id';
  
  // Configuração de fallback para desenvolvimento local (Chaves de placeholder)
  const fallbackConfig = {
    // ====================================================================
    // ✅ CHAVES FIREBASE CONFIGURADAS PARA USO LOCAL:
    //    Estes são os seus dados reais do projeto "cafeteria-app-teste".
    // ====================================================================
    apiKey: "AIzaSyD28OEECfouPKqRQMl6xGf471ZnO7KE3g4", 
    authDomain: "cafeteria-app-teste.firebaseapp.com", 
    projectId: "cafeteria-app-teste", 
    storageBucket: "cafeteria-app-teste.firebasestorage.app",
    messagingSenderId: "808694847987",
    appId: "1:808694847987:web:d5652032bc54f25e8f9a86"
    // ====================================================================
  };

  const firebaseConfig = customWindow.__firebase_config 
    ? JSON.parse(customWindow.__firebase_config) 
    : fallbackConfig;
    
  const initialAuthToken = customWindow.__initial_auth_token || null;
  
  // Estados do componente
  const [db, setDb] = useState<Firestore | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<string>('Inicializando Firebase...');
  const [menuData, setMenuData] = useState<MenuData>({});
  const [currentCategory, setCurrentCategory] = useState<string>('');
  
  // Estado para o Modal e Formulário
  const [isModalOpen, setIsModalOpen] = useState(false);
  const sortedCategories = Object.keys(menuData).sort();
  
  const [newItemForm, setNewItemForm] = useState<NewItemForm>({
    category: sortedCategories[0] || 'Cafés Clássicos', 
    icon: 'Coffee',
    name: '',
    description: '',
    price: 0,
    image: 'https://placehold.co/100x100/AAAAAA/FFFFFF?text=Item',
  });


  const collectionPath = userId 
    ? `artifacts/${appId}/users/${userId}/menu_data` 
    : '';

  // Efeito 1: Inicialização do Firebase e Autenticação
  useEffect(() => {
    
    try {
        setLogLevel('debug');
        const app = initializeApp(firebaseConfig);
        const firestore = getFirestore(app);
        const authService = getAuth(app);
        
        setDb(firestore);
        setLoadingStatus('Conectando e autenticando...');

        const unsubscribe = onAuthStateChanged(authService, async (user) => {
            if (user) {
                const uid = user.uid;
                setUserId(uid);
                setLoadingStatus('Autenticado. Carregando cardápio...');

                await seedDataIfEmpty(firestore, uid);
            } else {
                try {
                    if (initialAuthToken) {
                        await signInWithCustomToken(authService, initialAuthToken);
                    } else {
                        await signInAnonymously(authService);
                    }
                } catch (error) {
                    console.error("Erro na autenticação:", error);
                    const errorMessage = (error as Error).message || 'Verifique as chaves/regras de segurança.';
                    setLoadingStatus(`ERRO DE AUTENTICAÇÃO. ${errorMessage}`);
                }
            }
        });

        return () => unsubscribe();
    } catch (error) {
        console.error("Erro na inicialização do Firebase:", error);
        const errorMessage = (error as Error).message || 'Configuração inválida.';
        setLoadingStatus(`Falha ao inicializar o Firebase. ${errorMessage}`);
    }
  }, [initialAuthToken]); 

  // Efeito 2: Listener em Tempo Real (depende de db e userId)
  useEffect(() => {
    if (!db || !userId) return;

    const itemsCollection = collection(db, collectionPath);
    
    // Listener de tempo real (onSnapshot)
    const unsubscribe = onSnapshot(itemsCollection, (snapshot: QuerySnapshot<DocumentData>) => {
        const newMenuData: MenuData = {};
        
        snapshot.docs.forEach(doc => {
            // Adiciona o ID do documento ao objeto do item
            const item = { ...doc.data(), id: doc.id } as MenuItem;
            const category = item.category || 'Outros';
            
            if (!newMenuData[category]) {
                newMenuData[category] = [];
            }
            newMenuData[category].push(item);
        });

        setMenuData(newMenuData);
        setLoadingStatus('');

        const categories = Object.keys(newMenuData).sort();
        if (categories.length > 0) {
            // Define a categoria inicial ou mantém a atual
            if (!currentCategory || !categories.includes(currentCategory)) {
                setCurrentCategory(categories[0]);
            }
        } else {
             // Garante que o estado do formulário seja inicializado
            setNewItemForm(prev => ({
                ...prev,
                category: 'Cafés Clássicos',
            }));
        }

    }, (error) => {
        console.error("Erro ao receber dados do cardápio:", error);
        setLoadingStatus('Erro de conexão com o Firestore. Verifique as regras.');
    });

    return () => unsubscribe();
  }, [db, userId, collectionPath, currentCategory]);

  /**
   * Realiza o 'seeding' dos dados iniciais se a coleção estiver vazia.
   */
  const seedDataIfEmpty = useCallback(async (firestore: Firestore, uid: string) => {
    const path = `artifacts/${appId}/users/${uid}/menu_data`;
    const itemsCollection = collection(firestore, path);
    
    try {
        const snapshot = await getDocs(itemsCollection);

        if (snapshot.empty) {
            setLoadingStatus('Populando cardápio inicial...');
            
            // Cria um array de promessas de setDoc para rodar em paralelo (mais eficiente)
            const seedPromises = initialMenuData.map(item => {
                const { id, ...data } = item; // Separa o ID
                const itemDoc = doc(firestore, path, id);
                return setDoc(itemDoc, { id, ...data });
            });

            await Promise.all(seedPromises);
            console.log("Seeding concluído.");
            setLoadingStatus('Cardápio carregado com sucesso!');
        }
    } catch (error) {
        console.error("Erro durante o seeding dos dados:", error);
        setLoadingStatus('Erro ao popular o cardápio. Verifique as regras de segurança do Firestore.');
    }
  }, [appId]);
  
  // ----------------------
  // 4. Funções de Manipulação do Formulário
  // ----------------------
  
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setNewItemForm(prev => ({
      ...prev,
      // Garante que o preço seja tratado como número
      [name]: name === 'price' ? parseFloat(value) || 0 : value,
    }));
  };
  
  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validação de campos obrigatórios
    if (!db || !userId || !newItemForm.name || newItemForm.price <= 0) {
      setLoadingStatus('ERRO: Por favor, preencha o Nome e o Preço (maior que zero).');
      setTimeout(() => setLoadingStatus(''), 3000); // Limpa a mensagem de erro após 3s
      return;
    }

    try {
        setLoadingStatus('Adicionando novo item...');
        const path = `artifacts/${appId}/users/${userId}/menu_data`;
        const itemsCollection = collection(db, path);
        
        // Usa addDoc para permitir que o Firestore gere o ID do documento
        const docRef = await addDoc(itemsCollection, {
            ...newItemForm,
            price: parseFloat(String(newItemForm.price)), // Garante que é um float
        });
        
        // Atualiza o documento com o ID gerado pelo Firestore
        await setDoc(docRef, { ...newItemForm, id: docRef.id }, { merge: true });

        // Limpa o formulário e fecha o modal
        setNewItemForm({
             category: sortedCategories[0] || 'Cafés Clássicos',
             icon: 'Coffee',
             name: '',
             description: '',
             price: 0,
             image: 'https://placehold.co/100x100/AAAAAA/FFFFFF?text=Item',
        });
        setIsModalOpen(false);
        setLoadingStatus('Item adicionado com sucesso!');
        setTimeout(() => setLoadingStatus(''), 2000);

    } catch (error) {
        console.error("Erro ao adicionar item:", error);
        setLoadingStatus('ERRO ao salvar item. Verifique as **regras de segurança** do Firestore.');
    }
  };


  // ----------------------
  // 5. Funções de Renderização
  // ----------------------

  const currentItems = menuData[currentCategory] || [];

  const renderCategories = () => (
    <nav id="category-tabs" className="sticky top-20 z-10 bg-white px-2 py-3 shadow-inner overflow-x-auto whitespace-nowrap scrollbar-hide flex border-b border-gray-200">
      {Object.entries(menuData).sort().map(([category, items]) => {
        const isActive = category === currentCategory;
        const buttonClass = isActive
          ? 'bg-amber-800 text-white shadow-lg'
          : 'text-gray-700 hover:bg-amber-100 hover:text-amber-900 border border-transparent';
        
        return (
          <button
            key={category}
            className={`flex-shrink-0 px-4 py-2 mx-1 text-sm font-semibold rounded-full transition-all duration-200 ${buttonClass}`}
            onClick={() => setCurrentCategory(category)}
          >
            {category} <span className="ml-1 text-xs opacity-80">({items.length})</span>
          </button>
        );
      })}
       <button
            onClick={() => setIsModalOpen(true)}
            className="flex-shrink-0 ml-4 px-4 py-2 text-sm font-bold rounded-full bg-green-500 text-white hover:bg-green-600 transition-all duration-200 shadow-md"
        >
            + Adicionar Item
        </button>
    </nav>
  );

  const renderMenu = () => {
    if (loadingStatus) {
      const isError = loadingStatus.includes('ERRO') || loadingStatus.includes('Falha');
      return (
        <div className={`text-center p-8 ${isError ? 'text-red-600 bg-red-50 border border-red-200 rounded-lg' : 'text-gray-500'}`}>
          <p className="font-semibold">{loadingStatus}</p>
          {isError && (
              <div className="mt-4 text-sm text-red-700 p-2 bg-red-100 rounded">
                  <span className="font-bold">Ação Sugerida:</span> Se o cardápio não carregar, verifique as **Regras do Firestore** (permitindo `read` e `write` para usuários autenticados).
              </div>
          )}
        </div>
      );
    }
    
    if (currentItems.length === 0) {
        return (
            <p className="text-center text-gray-500 p-8">Nenhum item encontrado nesta categoria. Adicione um novo item!</p>
        );
    }
    
    // Adiciona o título da categoria com a contagem total de itens
    return (
      <div id="menu-container" className="space-y-6">
        <h2 className="text-3xl font-bold text-amber-900 mb-6 border-b pb-2">
            {currentCategory} ({currentItems.length} itens)
        </h2>
        
        {currentItems.map(item => {
          const formattedPrice = new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL',
          }).format(item.price);
          
          const itemIcon = iconMap[item.icon] || iconMap.default;

          return (
            <div 
              key={item.id}
              className="flex items-center space-x-4 p-4 bg-white border border-gray-100 rounded-xl shadow-md transition duration-300 hover:shadow-lg hover:border-amber-200"
            >
              {/* Imagem do Item */}
              <div className="flex-shrink-0 w-20 h-20 md:w-24 md:h-24 rounded-lg overflow-hidden border-2 border-amber-500">
                <img 
                  src={item.image || 'https://placehold.co/100x100/AAAAAA/FFFFFF?text=Item'} 
                  alt={`Imagem de ${item.name}`} 
                  className="w-full h-full object-cover"
                  onError={(e) => (e.currentTarget.src = 'https://placehold.co/100x100/AAAAAA/FFFFFF?text=Item')}
                />
              </div>
              
              {/* Detalhes do Item */}
              <div className="flex-grow">
                <h2 className="text-xl md:text-2xl font-bold text-amber-900 flex items-center">
                  {item.name}
                  {/* Ícone */}
                  <span className="text-xl ml-2 text-amber-700">{itemIcon}</span>
                </h2>
                <p className="text-sm text-gray-600 mt-1">{item.description}</p>
              </div>

              {/* Preço */}
              <div className="flex-shrink-0 text-right">
                <span className="text-2xl font-extrabold text-green-600">{formattedPrice}</span>
              </div>
            </div>
          );
        })}
      </div>
    );
  };
  
  const renderAddItemModal = () => {
    if (!isModalOpen) return null;
    
    // Converte o objeto de ícones em uma lista de opções
    const iconOptions = Object.keys(iconMap).filter(key => key !== 'default');
    
    // Determina a categoria padrão para o formulário
    const defaultCategory = sortedCategories.includes(newItemForm.category) 
        ? newItemForm.category 
        : sortedCategories[0] || 'Cafés Clássicos';

    // Se o usuário selecionar 'Nova Categoria', usa o valor temporário 'Nova Categoria'
    const currentCategoryForForm = newItemForm.category === 'Nova Categoria' ? '' : defaultCategory;

    return (
        <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center z-50 p-4" onClick={() => setIsModalOpen(false)}>
            <div 
                className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto"
                onClick={e => e.stopPropagation()} // Impede que o clique interno feche o modal
            >
                <h2 className="text-2xl font-bold text-amber-900 mb-4 border-b pb-2">Adicionar Novo Item ao Cardápio</h2>
                <form onSubmit={handleAddItem} className="space-y-4">
                    
                    {/* Nome do Item */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Nome do Item</label>
                        <input 
                            type="text" 
                            name="name"
                            value={newItemForm.name}
                            onChange={handleInputChange}
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                            required
                        />
                    </div>
                    
                    {/* Descrição */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Descrição</label>
                        <textarea 
                            name="description"
                            value={newItemForm.description}
                            onChange={handleInputChange}
                            rows={2}
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                        />
                    </div>
                    
                    <div className="flex space-x-4">
                        {/* Preço */}
                        <div className="flex-1">
                            <label className="block text-sm font-medium text-gray-700">Preço (R$)</label>
                            <input 
                                type="number" 
                                name="price"
                                value={newItemForm.price > 0 ? newItemForm.price : ''}
                                onChange={handleInputChange}
                                step="0.01"
                                min="0.01"
                                placeholder="0.00"
                                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                                required
                            />
                        </div>

                        {/* Categoria (Dropdown ou Input) */}
                        <div className="flex-1">
                            <label className="block text-sm font-medium text-gray-700">Categoria</label>
                            {/* Dropdown para categorias existentes */}
                            <select 
                                name="category"
                                value={newItemForm.category}
                                onChange={handleInputChange}
                                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                                required
                            >
                                {sortedCategories.map(cat => (
                                    <option key={cat} value={cat}>{cat}</option>
                                ))}
                                {/* Opção para nova categoria */}
                                <option value="Nova Categoria">--- Nova Categoria ---</option>
                            </select>
                            
                            {/* Input para nova categoria, se selecionado */}
                            {newItemForm.category === 'Nova Categoria' && (
                                <input
                                    type="text"
                                    name="category"
                                    value={currentCategoryForForm} // Valor vazio para ser preenchido
                                    onChange={handleInputChange}
                                    placeholder="Nome da Nova Categoria"
                                    className="mt-2 block w-full border border-amber-500 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                                    required
                                />
                            )}
                            {/* Garante que, se for uma nova categoria, o valor real seja inserido no state */}
                            {newItemForm.category === 'Nova Categoria' && (
                                <input 
                                    type="hidden" 
                                    name="category" 
                                    value={newItemForm.category}
                                />
                            )}
                        </div>
                    </div>
                    
                    {/* Ícone e Imagem */}
                    <div className="flex space-x-4">
                        {/* Ícone */}
                        <div className="flex-1">
                            <label className="block text-sm font-medium text-gray-700">Ícone ({iconMap[newItemForm.icon]})</label>
                            <select 
                                name="icon"
                                value={newItemForm.icon}
                                onChange={handleInputChange}
                                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                                required
                            >
                                {iconOptions.map(icon => (
                                    <option key={icon} value={icon}>{iconMap[icon]} {icon}</option>
                                ))}
                            </select>
                        </div>

                        {/* Imagem URL */}
                        <div className="flex-1">
                            <label className="block text-sm font-medium text-gray-700">URL da Imagem</label>
                            <input 
                                type="text" 
                                name="image"
                                value={newItemForm.image}
                                onChange={handleInputChange}
                                placeholder="URL (opcional)"
                                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 focus:ring-amber-500 focus:border-amber-500"
                            />
                        </div>
                    </div>

                    {/* Botões */}
                    <div className="flex justify-end space-x-3 pt-4">
                        <button
                            type="button"
                            onClick={() => setIsModalOpen(false)}
                            className="px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 hover:bg-gray-50 transition duration-150"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            className="px-4 py-2 bg-amber-800 text-white text-sm font-medium rounded-md shadow-lg hover:bg-amber-900 transition duration-150"
                        >
                            Salvar Item
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
  };


  // ----------------------
  // 6. Estrutura do JSX (Renderização Final)
  // ----------------------

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f7f3f0', fontFamily: 'Inter, sans-serif' }}>
      <div className="max-w-4xl mx-auto bg-white shadow-2xl rounded-xl overflow-hidden">
        
        {/* Cabeçalho Fixo */}
        <header className="sticky top-0 z-20 bg-white p-4 border-b-4 border-amber-800 shadow-md">
          <h1 className="text-3xl font-extrabold text-amber-900 text-center">O Grão Perfeito (TypeScript)</h1>
          <p className="text-center text-amber-700 mt-1">Seu café, sua pausa, seu momento.</p>
        </header>

        {/* Área de Categorias e Botão Adicionar */}
        {renderCategories()}

        {/* Área Principal do Cardápio */}
        <main className="p-4 md:p-6">
          {renderMenu()}
        </main>

        {/* Rodapé para informações do usuário */}
        <footer className="p-4 bg-amber-50 text-amber-700 text-xs text-center border-t border-amber-200">
            <p>ID do Usuário (Firestore): <span className="font-mono text-gray-700">{userId || 'Carregando/Não Autenticado'}</span></p>
        </footer>
      </div>
      
      {/* Modal de Adicionar Item */}
      {renderAddItemModal()}
    </div>
  );
}

export default App;
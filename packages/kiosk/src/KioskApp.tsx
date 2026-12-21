"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CartView, Menu, MenuItem, OrderCreatedResponse, OrderType } from "@kiosk/contracts";
import { LoadingImage, cn } from "@kiosk/ui";
import { createVoiceApi, type VoiceApi } from "@kiosk/voice";

import type { KioskApi } from "./api";
import { CartPanel } from "./CartPanel";
import { ItemCustomizer, type CustomizerResult } from "./ItemCustomizer";
import { KioskVoiceOverlay } from "./KioskVoiceOverlay";
import { MenuGrid } from "./MenuGrid";
import { OrderConfirmation } from "./OrderConfirmation";

export function KioskApp({
  api,
  tableId,
  collectSms = false,
}: {
  api: KioskApi;
  tableId?: string;
  collectSms?: boolean;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [orderType, setOrderType] = useState<OrderType>("dine-in");
  const [created, setCreated] = useState<OrderCreatedResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [showCart, setShowCart] = useState(false);
  const [showAI, setShowAI] = useState(false);
  const [voice, setVoice] = useState<VoiceApi>();

  useEffect(() => {
    setVoice(createVoiceApi());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.getMenu(), api.createSession()])
      .then(([nextMenu, session]) => {
        if (!active) return;
        setMenu(nextMenu);
        setCart(session);
        setCategoryId(nextMenu.categories[0]?.id ?? "");
      })
      .catch((reason: Error) => active && setError(reason.message));
    return () => {
      active = false;
    };
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }, []);

  const addLine = (result: CustomizerResult) => {
    if (!cart) return;
    void run(async () => {
      setCart(await api.addLine(cart.sessionId, result));
      setSelected(null);
    });
  };

  const changeQuantity = (lineId: string, quantity: number) => {
    if (!cart) return;
    void run(async () => setCart(await api.updateLine(cart.sessionId, lineId, { quantity })));
  };

  const removeLine = (lineId: string) => {
    if (!cart) return;
    void run(async () => setCart(await api.removeLine(cart.sessionId, lineId)));
  };

  const clear = () => {
    if (!cart) return;
    void run(async () => setCart(await api.clearCart(cart.sessionId)));
  };

  const checkout = () => {
    if (!cart) return;
    void run(async () => {
      setCreated(
        await api.createOrder({
          sessionId: cart.sessionId,
          orderType,
          tableId: tableId ?? null,
          customerPhone: collectSms ? phone.trim() || null : null,
          smsConsent: collectSms ? smsConsent : false,
        }),
      );
      setShowCart(false);
    });
  };

  const newOrder = () => {
    void run(async () => {
      setCreated(null);
      setCart(await api.createSession());
    });
  };

  const categoryName = useMemo(
    () => menu?.categories.find((category) => category.id === categoryId)?.name ?? "Menu",
    [menu, categoryId],
  );

  if (created) return <OrderConfirmation created={created} onNewOrder={newOrder} />;
  if (!menu || !cart) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-red to-red-700 p-6 text-center text-white">
        {error ?? "Loading the menu…"}
      </div>
    );
  }

  const categoryImage = (id: string, fallback: string | null): string | null => {
    const preferred: Record<string, string> = {
      "family-meals": "chickenjoy-bucket-family-meals",
      sides: "jolly-crispy-fries-regular",
      desserts: "peach-mango-pie",
      beverages: "coke-regular",
    };
    const itemId = preferred[id];
    return (itemId && menu.items.find((item) => item.id === itemId)?.image) || fallback;
  };

  const itemCount = cart.pricing.lines.reduce((sum, line) => sum + line.quantity, 0);
  const cartProps = {
    cart,
    orderType,
    busy,
    onOrderType: setOrderType,
    onQuantity: changeQuantity,
    onRemove: removeLine,
    onClear: clear,
    onCheckout: checkout,
    sms: collectSms
      ? { phone, consent: smsConsent, onPhone: setPhone, onConsent: setSmsConsent }
      : undefined,
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-brand-red to-red-700 p-0 sm:p-3 lg:p-5">
      <main className="mx-auto flex h-[100dvh] w-full max-w-[1600px] flex-col overflow-hidden bg-white/95 shadow-2xl sm:h-[calc(100dvh-1.5rem)] sm:rounded-3xl lg:h-[calc(100dvh-2.5rem)]">
        {error && (
          <div role="alert" className="bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <aside className="no-scrollbar w-[104px] shrink-0 space-y-2.5 overflow-y-auto border-r border-red-100 bg-white/80 p-2 sm:w-32 sm:space-y-3 sm:p-3 md:w-40 lg:w-48">
            {menu.categories.map((category) => {
              const active = category.id === categoryId;
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryId(category.id)}
                  className={cn(
                    "w-full overflow-hidden rounded-2xl text-left shadow-sm transition-all",
                    active
                      ? "scale-[1.02] ring-2 ring-brand-red ring-offset-2"
                      : "hover:-translate-y-0.5 hover:shadow-md",
                  )}
                >
                  <div className="relative aspect-square bg-gradient-to-br from-red-100 to-yellow-100">
                    <LoadingImage
                      src={categoryImage(category.id, category.image)}
                      alt={category.name}
                      className="h-full w-full object-cover"
                      fallback={<span className="text-4xl">🍽️</span>}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                    <p className="absolute bottom-1.5 left-2 right-2 text-[11px] font-bold leading-tight text-white drop-shadow sm:text-xs">
                      {category.name}
                    </p>
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="flex min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-end justify-between px-4 pb-2 pt-4">
              <h1 className="text-2xl font-extrabold tracking-tight text-red-800 drop-shadow-sm md:text-3xl">
                {categoryName}
              </h1>
              {tableId && (
                <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
                  Table {tableId}
                </span>
              )}
            </header>
            <div className="no-scrollbar flex-1 overflow-y-auto px-3 pb-28 sm:px-4">
              <MenuGrid menu={menu} categoryId={categoryId} onSelect={setSelected} />
            </div>
          </section>
        </div>
      </main>

      <div className="fixed bottom-6 right-5 z-40 flex flex-col items-end gap-3 sm:bottom-8 sm:right-8">
        <button
          type="button"
          onClick={() => setShowCart(true)}
          disabled={itemCount === 0}
          aria-label="Open cart"
          className={cn(
            "relative flex h-16 w-16 items-center justify-center rounded-full text-3xl shadow-2xl transition sm:h-20 sm:w-20",
            itemCount > 0
              ? "bg-white text-brand-red hover:scale-105"
              : "cursor-not-allowed bg-white/50 text-neutral-400 opacity-60",
          )}
        >
          🛒
          {itemCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full border-4 border-white bg-brand-yellow text-xs font-black text-red-700">
              {itemCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setShowAI(true)}
          aria-label="Open Jollibee AI"
          className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-yellow shadow-2xl transition hover:scale-105 hover:bg-yellow-400 sm:h-20 sm:w-20"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-2xl shadow-inner sm:h-14 sm:w-14 sm:text-3xl">
            🤖
          </span>
        </button>
      </div>

      {showCart && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-6"
          onClick={() => setShowCart(false)}
        >
          <div
            className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white sm:h-[90%] sm:rounded-3xl"
            onClick={(event) => event.stopPropagation()}
          >
            <CartPanel {...cartProps} onClose={() => setShowCart(false)} />
          </div>
        </div>
      )}

      {showAI && (
        <KioskVoiceOverlay
          api={api}
          sessionId={cart.sessionId}
          cart={cart}
          menu={menu}
          voice={voice}
          onCart={setCart}
          onOrder={(order, token) => {
            setShowAI(false);
            setCreated({
              order,
              token: token ?? "",
              tokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            });
          }}
          onEditOrder={() => {
            setShowAI(false);
            setShowCart(true);
          }}
          onClose={() => setShowAI(false)}
        />
      )}

      {selected && (
        <ItemCustomizer
          item={selected}
          groups={menu.optionGroups}
          onAdd={addLine}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

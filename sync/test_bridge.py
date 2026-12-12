import unittest
from async_rithmic.protocol_buffers.response_show_fill_history_pb2 import ResponseShowFillHistory
from bridge import rfill, journal


def fill(i, side, qty, price, contract="MNQZ6"):
    return rfill(ResponseShowFillHistory(account_id="a", basket_id="ord", fill_id=str(i),
                 symbol=contract, transaction_type=side, ssboe=1797000000+i,
                 fill_price=price, fill_size=qty), "a")


class Tests(unittest.TestCase):
    def test_reverse(self):
        rows, left = journal("Rithmic","a",[fill(1,"Buy",3,20000),fill(2,"Sell",1,20010),
                          fill(3,"Sell",4,20005),fill(4,"Buy",2,20002)],0.75)
        self.assertEqual([(r["side"],r["qty"],r["fee"]) for r in rows],
                         [("LONG",1,1.5),("LONG",2,3),("SHORT",2,3)])
        self.assertEqual(left,0)

    def test_dates(self):
        self.assertEqual(journal("R","a",[fill(1,"B",1,1),fill(2,"S",1,1,"MNQH7")],0),([],2))

    def test_identity(self):
        def ids(ac):
            return journal("R",ac,[fill(1,"B",1,1),fill(2,"S",1,2)],0)[0][0]["id"]
        self.assertEqual(ids("a"),ids("a"))
        self.assertNotEqual(ids("a"),ids("b"))

    def test_invalid(self):
        with self.assertRaises(ValueError):
            fill(1,"?",1,1)
        with self.assertRaises(ValueError):
            rfill(ResponseShowFillHistory(account_id="b"),"a")


if __name__ == "__main__":
    unittest.main()
